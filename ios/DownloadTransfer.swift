import Foundation
import NitroModules

/// One download over its own URLSession. The session's serial delegate queue owns this object's
/// state, and the session retains this delegate until the download settles, so dropping every JS
/// reference does not stop it (ADR-0003). The body goes to a partial file beside the destination.
/// Once the body is complete the operation commits and the partial file is swapped in, so an
/// abort after that is too late. A stopped or failed download removes its partial file before it
/// rejects, unless it is resumable: then it keeps the file and records resume data.
final class DownloadTransfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let operation: HybridTransferOperation
  private let plan: DownloadPlan
  private let holds: TransferHolds
  private let progress: TransferProgressReporter?
  private let promise = Promise<any HybridFileSpec>()
  private let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.network.download"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  /// Known from the start when resumed, otherwise once the reply has named the file.
  private var partial: DownloadPartialFile?
  /// The validator of the reply the partial file holds.
  private var validator: String?
  private var offset: Int64 = 0
  private var done: Int64 = 0
  /// The partial file's length once the reply's announced body has arrived; nil when the reply
  /// announced none. A download that ends short of it was cut.
  private var announcedEnd: Int64?
  private var failure: Error?
  private var alreadyComplete = false

  private init(operation: HybridTransferOperation, plan: DownloadPlan, holds: TransferHolds, progress: TransferProgressReporter?) {
    self.operation = operation
    self.plan = plan
    self.holds = holds
    self.progress = progress
    super.init()
  }

  /// Starts the download on its own queue and returns the promise it settles. The test holds are claimed now.
  static func start(
    operation: HybridTransferOperation, plan: DownloadPlan, onProgress: ((ByteProgress) -> Void)?
  ) -> Promise<any HybridFileSpec> {
    let transfer = DownloadTransfer(
      operation: operation, plan: plan, holds: TransferHolds(), progress: onProgress.map(TransferProgressReporter.init))
    transfer.queue.addOperation { transfer.begin() }
    return transfer.promise
  }

  private func begin() {
    do {
      try operation.begin()
      try checkBeforeRequest()
      offset = try resumeOffset()
      let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: queue)
      let task = session.dataTask(with: request())
      operation.onCancel { task.cancel() }
      task.resume()
    } catch {
      fail(error)
    }
  }

  /// Destination problems that need no reply reject before any request.
  private func checkBeforeRequest() throws {
    switch plan.target {
    case .exactFile(let snapshot):
      try DownloadPartialFile.checkDestination(snapshot, overwrite: plan.overwrite)
    case .namedInFolder(let folder):
      guard try folder.withAccess({ try FileSystemDirectoryIO.metadata($0) }) != nil else {
        throw FileSystemError(.notFound, "The destination folder does not exist")
      }
    case .resumed(let data, let folder):
      let resumed = try DownloadPartialFile(folder: folder, name: data.name, partialName: data.partialName)
      partial = resumed
      validator = data.validator
      try resumed.checkDestination(overwrite: plan.overwrite)
    }
  }

  /// The partial file's length when a resume can ask for the rest; 0 to start over.
  private func resumeOffset() throws -> Int64 {
    guard let partial, validator != nil else { return 0 }
    return try partial.partialLength() ?? 0
  }

  private func request() -> URLRequest {
    var request = plan.request
    // Byte offsets must count the file itself, not a compressed encoding of it.
    if request.value(forHTTPHeaderField: "Accept-Encoding") == nil {
      request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    }
    if offset > 0, let validator {
      request.setValue("bytes=\(offset)-", forHTTPHeaderField: "Range")
      request.setValue(validator, forHTTPHeaderField: "If-Range")
    }
    return request
  }

  // MARK: Session callbacks

  /// Follows a redirect within the request's origin and stops at one to another origin.
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(response.fileSystemFollowUp(request))
  }

  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    do {
      completionHandler(try receive(response))
    } catch {
      failure = error
      completionHandler(.cancel)
    }
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard failure == nil, let partial else { return }
    do {
      try partial.write(data)
      done += Int64(data.count)
      progress?.update(done: done)
      try holds.afterChunk()
      try operation.requireActive()
    } catch {
      failure = error
      dataTask.cancel()
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    if let failure {
      fail(failure)
    } else if let error, !alreadyComplete {
      fail(FileSystemError.urlSessionFailure(error))
    } else {
      finish()
    }
  }

  // MARK: Reply

  /// Opens the partial file for a 2xx reply. A reply outside 2xx records its status and writes nothing.
  private func receive(_ response: URLResponse) throws -> URLSession.ResponseDisposition {
    guard let response = response as? HTTPURLResponse else {
      throw FileSystemError(.networkError, "The reply was not an HTTP reply")
    }
    if partial != nil, DownloadReply.isAlreadyComplete(response, offset: offset) {
      alreadyComplete = true
      done = offset
      progress?.start(done: offset, total: offset)
      return .cancel
    }
    guard (200...299).contains(response.statusCode) else {
      operation.record(status: response.statusCode)
      throw FileSystemError(.httpError, "HTTP \(response.statusCode)")
    }
    let reply = try DownloadReply(response, offset: offset)
    let placed = try partial ?? place(named: response.fileSystemDownloadName)
    partial = placed
    validator = reply.continues ? reply.validator ?? validator : reply.validator
    done = reply.continues ? offset : 0
    announcedEnd = response.fileSystemAnnouncedBodyLength.map { done + $0 }
    try placed.open(continuing: reply.continues)
    progress?.start(done: done, total: reply.total)
    return .allow
  }

  private func place(named name: String) throws -> DownloadPartialFile {
    switch plan.target {
    case .exactFile(let snapshot):
      let folder = snapshot.at(snapshot.url.deletingLastPathComponent())
      return try DownloadPartialFile(
        folder: folder, name: snapshot.url.lastPathComponent, partialName: DownloadPartialFile.newPartialName())
    case .namedInFolder(let folder):
      try FileSystemEntryName.validate(name)
      let placed = try DownloadPartialFile(folder: folder, name: name, partialName: DownloadPartialFile.newPartialName())
      try placed.checkDestination(overwrite: plan.overwrite)
      return placed
    case .resumed(let data, let folder):
      return try DownloadPartialFile(folder: folder, name: data.name, partialName: data.partialName)
    }
  }

  // MARK: Settlement

  private func finish() {
    guard let partial else {
      fail(FileSystemError(.unknown, "The download finished without a file"))
      return
    }
    if let announcedEnd, done < announcedEnd {
      fail(FileSystemError(.networkError, "The connection closed before the whole body arrived"))
      return
    }
    do {
      try partial.install(overwrite: plan.overwrite, operation: operation)
      let file = HybridFile(snapshot: try partial.destination())
      holds.beforeSettle()
      progress?.finish()
      holds.release()
      promise.resolve(withResult: file)
    } catch {
      fail(error)
    }
  }

  /// Rejects after cleanup, with `cancelled` when a cancel won. A resumable download keeps its
  /// partial file and records resume data; any other removes it first, unless the install had
  /// already committed, when the partial file is kept and named in the error.
  private func fail(_ error: Error) {
    var failure = operation.rejection(for: error)
    if let partial {
      if partial.committed {
        try? partial.closeSink()
        if plan.resumable { keep(partial) }
        failure = FileSystemError(
          failure.code, "\(failure.message); completed download retained as '\(partial.partialName)'")
      } else if plan.resumable {
        try? partial.closeSink()
        keep(partial)
      } else {
        do {
          try partial.discard()
        } catch {
          failure = failure.appendingCleanupFailure(error, label: "partial file cleanup failed")
        }
      }
    }
    holds.release()
    promise.reject(withError: failure)
  }

  /// Records resume data for a partial file that is still there.
  private func keep(_ partial: DownloadPartialFile) {
    guard (try? partial.partialLength()) != nil, let url = plan.request.url?.absoluteString else { return }
    let data = DownloadResumeData(
      url: url, headers: plan.headers, folderURI: partial.folder.url.absoluteString, name: partial.name,
      partialName: partial.partialName, overwrite: plan.overwrite, validator: validator)
    if let encoded = try? data.encoded() { operation.record(resumeData: encoded) }
  }

}
