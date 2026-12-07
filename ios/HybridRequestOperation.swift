import Foundation

/// Keeps request's native operation separate while sharing cancellation arbitration.
final class HybridRequestOperation: HybridRequestOperationSpec, @unchecked Sendable {
  private let cancellation = OperationCancellation(subject: "request")
  private let progressLock = NSLock()
  private var completedProgress: ByteProgress?

  var finalBytesDone: Double? { progressLock.withLock { completedProgress?.bytesDone } }
  var finalTotalBytes: Double? { progressLock.withLock { completedProgress?.totalBytes } }

  func recordFinalProgress(_ progress: ByteProgress) {
    progressLock.withLock { completedProgress = progress }
  }

  func cancel() throws { cancellation.cancel() }
  func begin() throws { try cancellation.begin() }
  func requireActive() throws { try cancellation.requireActive() }
  func commit() throws { try cancellation.commit() }
  func commitCompleted() { cancellation.commitCompleted() }
}
