import Foundation
import NitroModules

/// The delegate queue owns this state; the session retains this delegate until it settles, so
/// dropping every JS reference does not stop it (ADR-0003). It commits once the body is complete.
final class DownloadTransfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let operation: HybridTransferOperation
  private let plan: DownloadPlan
  private let holds: TransferHolds
  private let progress: TransferProgressReporter?
  /// Called for a resumable download once the partial file is open, and emptied when starting over.
  private let onResumeData: ((String) -> Void)?
  private let promise = Promise<any HybridFileSpec>()
  private let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.network.download"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  /// Known from the start when resumed, otherwise once the reply has named the file.
  private var partial: DownloadPartialFile?
  /// Held by a resumable download from the moment its partial file exists until it settles.
  private var claim: PartialFileClaim?
  private var validator: String?
  private var offset: Int64 = 0
  private var done: Int64 = 0
  /// Nil when the reply announced no length; ending short of it means the body was cut.
  private var announcedEnd: Int64?
  private var failure: Error?
  private var alreadyComplete = false
  /// The reply was about another version of the file, so a new request asks for all of it.
  private var startsOver = false
  /// Once true, the caller's headers stay off, even back at the first origin (ADR-0042).
  private var leftOrigin = false

  private init(
    operation: HybridTransferOperation, plan: DownloadPlan, holds: TransferHolds, progress: TransferProgressReporter?,
    onResumeData: ((String) -> Void)?
  ) {
    self.operation = operation
    self.plan = plan
    self.holds = holds
    self.progress = progress
    self.onResumeData = onResumeData
    super.init()
  }

  /// The test holds are claimed now, on the calling thread.
  static func start(
    operation: HybridTransferOperation, plan: DownloadPlan, onProgress: ((ByteProgress) -> Void)?,
    onResumeData: ((String) -> Void)?
  ) -> Promise<any HybridFileSpec> {
    let transfer = DownloadTransfer(
      operation: operation, plan: plan, holds: TransferHolds(), progress: onProgress.map(TransferProgressReporter.init),
      onResumeData: onResumeData)
    transfer.queue.addOperation { transfer.claimPartialFile() }
    return transfer.promise
  }

  /// A resume begins once a download that still writes its partial file has stopped.
  private func claimPartialFile() {
    guard case .resumed(let data, _) = plan.target else {
      begin()
      return
    }
    claim = PartialFileClaim.take(data.partialName, for: operation) { [self] in
      queue.addOperation { self.begin() }
    }
  }

  private func begin() {
    do {
      try operation.begin()
      try checkBeforeRequest()
      offset = try resumeOffset()
      send()
    } catch {
      fail(error)
    }
  }

  private func send() {
    let configuration = URLSessionConfiguration.ephemeral
    // An ephemeral session still sends a reply's cookies on to the next redirect (ADR-0042).
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.httpCookieStorage = nil
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
    let task = session.dataTask(with: request())
    operation.onCancel { task.cancel() }
    task.resume()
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

  private func resumeOffset() throws -> Int64 {
    guard let partial, validator != nil else { return 0 }
    return try partial.partialLength() ?? 0
  }

  private func request() -> URLRequest {
    var request = plan.request
    let callerEncoding = request.value(forHTTPHeaderField: "Accept-Encoding")
    for (name, value) in ownHeaders() {
      request.setValue(value, forHTTPHeaderField: name)
    }
    // At the origin they named, the caller may choose the encoding.
    if let callerEncoding { request.setValue(callerEncoding, forHTTPHeaderField: "Accept-Encoding") }
    return request
  }

  /// The headers this library adds, which also go to another origin.
  private func ownHeaders() -> [String: String] {
    // Byte offsets must count the file itself, not a compressed encoding of it.
    var headers = ["Accept-Encoding": "identity"]
    if offset > 0, let validator {
      headers["Range"] = "bytes=\(offset)-"
      headers["If-Range"] = validator
    }
    return headers
  }

  /// URLSession drops credentials such as `Authorization` from every redirect.
  private func restoringCallerHeaders(_ proposed: URLRequest) -> URLRequest {
    var request = proposed
    for (name, value) in plan.headers where request.value(forHTTPHeaderField: name) == nil {
      request.setValue(value, forHTTPHeaderField: name)
    }
    return request
  }

  // MARK: Session callbacks

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    guard response.fileSystemStaysInOrigin(request) else {
      leftOrigin = true
      completionHandler(response.fileSystemFollowUpElsewhere(request, headers: ownHeaders()))
      return
    }
    completionHandler(leftOrigin ? request : restoringCallerHeaders(request))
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
    if startsOver {
      startsOver = false
      offset = 0
      leftOrigin = false
      send()
    } else if let failure {
      fail(failure)
    } else if let error, !alreadyComplete {
      fail(FileSystemError.urlSessionFailure(error))
    } else {
      finish()
    }
  }

  // MARK: Reply

  private func receive(_ response: URLResponse) throws -> URLSession.ResponseDisposition {
    guard let response = response as? HTTPURLResponse else {
      throw FileSystemError(.networkError, "The reply was not an HTTP reply")
    }
    if DownloadReply.isOtherVersion(response, offset: offset, validator: validator) {
      startsOver = true
      return .cancel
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
    if plan.resumable, let data = resumeData(for: placed) {
      if claim == nil { claim = PartialFileClaim.take(placed.partialName, for: operation) }
      onResumeData?(data)
    }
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
      claim?.release()
      promise.resolve(withResult: file)
    } catch {
      fail(error)
    }
  }

  /// A resumable download keeps its partial file; any other removes it, unless the install had
  /// committed: then it is kept and named in the error.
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
    claim?.release()
    promise.reject(withError: failure)
  }

  private func keep(_ partial: DownloadPartialFile) {
    guard (try? partial.partialLength()) != nil, let data = resumeData(for: partial) else { return }
    operation.record(resumeData: data)
  }

  private func resumeData(for partial: DownloadPartialFile) -> String? {
    guard let url = plan.request.url?.absoluteString else { return nil }
    let data = DownloadResumeData(
      url: url, headers: plan.headers, folderURI: partial.folder.url.absoluteString, name: partial.name,
      partialName: partial.partialName, overwrite: plan.overwrite, validator: validator)
    return try? data.encoded()
  }
}
