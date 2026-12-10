import Foundation
import NitroModules

/// The delegate queue owns this state; the session retains this delegate until it settles, so
/// dropping every JS reference does not stop it (ADR-0003). It commits when the reply arrives.
final class UploadTransfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private static let replyLimit = 16 * 1024 * 1024
  private let operation: HybridTransferOperation
  private let plan: UploadPlan
  private let holds: TransferHolds
  private let progress: TransferProgressReporter?
  private let promise = Promise<UploadResult>()
  private let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.network.upload"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  private var reply = Data()
  private var sent: Int64 = 0
  private var failure: Error?
  /// Removed before the upload settles.
  private var temporaryBody: URL?
  /// URLSession reads the source after `begin` returns, so one `withAccess` closure cannot cover it.
  private var accessing = false

  private init(operation: HybridTransferOperation, plan: UploadPlan, holds: TransferHolds, progress: TransferProgressReporter?) {
    self.operation = operation
    self.plan = plan
    self.holds = holds
    self.progress = progress
    super.init()
  }

  /// The test holds are claimed now, on the calling thread.
  static func start(operation: HybridTransferOperation, plan: UploadPlan, onProgress: ((ByteProgress) -> Void)?) -> Promise<UploadResult> {
    let transfer = UploadTransfer(
      operation: operation, plan: plan, holds: TransferHolds(), progress: onProgress.map(TransferProgressReporter.init))
    transfer.queue.addOperation { transfer.begin() }
    return transfer.promise
  }

  private func begin() {
    do {
      try operation.begin()
      if plan.source.lease == nil { accessing = plan.source.url.startAccessingSecurityScopedResource() }
      let (request, body) = try prepare()
      let total = try plan.source.withAccess { _ in try FileSystemFileIO.metadata(body) }.map { Int64($0.st_size) }
      progress?.start(done: 0, total: total)
      let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: queue)
      let task = session.uploadTask(with: request, fromFile: body)
      operation.onCancel { task.cancel() }
      task.resume()
    } catch {
      fail(error)
    }
  }

  private func prepare() throws -> (URLRequest, URL) {
    let source = plan.source.url
    guard try plan.source.withAccess({ try FileSystemFileIO.metadata($0) }) != nil else {
      throw FileSystemError(.notFound, "The file to upload does not exist")
    }
    var request = plan.request
    guard let multipart = plan.multipart else {
      request.setValue(plan.contentType, forHTTPHeaderField: "Content-Type")
      return (request, source)
    }
    let written = try plan.source.withAccess { url in
      try MultipartBody.write(
        file: url, fileName: url.lastPathComponent, fileContentType: plan.contentType,
        fieldName: multipart.fieldName ?? "file", fields: multipart.fields ?? [:],
        beforeRead: operation.requireActive)
    }
    temporaryBody = written.url
    request.setValue(written.contentType, forHTTPHeaderField: "Content-Type")
    return (request, written.url)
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
    _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
    totalBytesSent: Int64, totalBytesExpectedToSend: Int64
  ) {
    guard failure == nil else { return }
    sent = totalBytesSent
    progress?.update(done: totalBytesSent)
    do {
      try holds.afterChunk()
      try operation.requireActive()
    } catch {
      failure = error
      task.cancel()
    }
  }

  /// Keeps the reply's body in memory, so one over `replyLimit` ends the upload `networkError`.
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard failure == nil else { return }
    guard reply.count + data.count <= Self.replyLimit else {
      failure = FileSystemError(.networkError, "The reply's body is larger than 16 MiB")
      dataTask.cancel()
      return
    }
    reply.append(data)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    if let failure {
      fail(failure)
    } else if let error {
      fail(FileSystemError.urlSessionFailure(error))
    } else if let response = task.response as? HTTPURLResponse {
      finish(response)
    } else {
      fail(FileSystemError(.networkError, "The reply was not an HTTP reply"))
    }
  }

  // MARK: Settlement

  private func finish(_ response: HTTPURLResponse) {
    if let announced = response.fileSystemAnnouncedBodyLength, Int64(reply.count) < announced {
      // The result carries the reply's body, so a cut body is no result.
      fail(FileSystemError(.networkError, "The connection closed before the whole reply arrived"))
      return
    }
    do {
      try operation.commit()
      // The upload has finished; a body file that cannot be removed does not undo it.
      _ = cleanUp()
      holds.beforeSettle()
      progress?.finish()
      holds.release()
      promise.resolve(withResult: UploadResult(
        status: Double(response.statusCode), headers: response.fileSystemLowercasedHeaders,
        body: String(decoding: reply, as: UTF8.self)))
    } catch {
      fail(error)
    }
  }

  private func fail(_ error: Error) {
    var failure = operation.rejection(for: error)
    if let cleanup = cleanUp() {
      failure = failure.appendingCleanupFailure(cleanup, label: "multipart body cleanup failed")
    }
    holds.release()
    promise.reject(withError: failure)
  }

  /// Returns a failed removal.
  private func cleanUp() -> Error? {
    var failure: Error?
    if let temporaryBody {
      do {
        try FileManager.default.removeItem(at: temporaryBody)
      } catch {
        failure = error
      }
    }
    temporaryBody = nil
    if accessing { plan.source.url.stopAccessingSecurityScopedResource() }
    accessing = false
    return failure
  }
}
