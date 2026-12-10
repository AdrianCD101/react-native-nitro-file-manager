import Foundation
import NitroModules

/// Cancel and commit make one terminal choice (ADR-0001). Rejections reach JS as messages only,
/// so the HTTP status and resume data are recorded here for the JS wrapper.
final class HybridTransferOperation: HybridTransferOperationSpec, @unchecked Sendable {
  private let cancellation = OperationCancellation(subject: "transfer")
  private let lock = NSLock()
  private var stop: (() -> Void)?
  private var status: Double?
  private var resume: String?

  var httpStatus: Double? {
    lock.lock()
    defer { lock.unlock() }
    return status
  }

  var resumeData: String? {
    lock.lock()
    defer { lock.unlock() }
    return resume
  }

  func cancel() throws {
    cancelIfActive()
  }

  /// Returns whether this cancel won.
  @discardableResult
  func cancelIfActive() -> Bool {
    guard cancellation.cancel() else { return false }
    lock.lock()
    let stop = self.stop
    lock.unlock()
    stop?()
    return true
  }

  func begin() throws { try cancellation.begin() }
  func requireActive() throws { try cancellation.requireActive() }
  func commit() throws { try cancellation.commit() }

  /// Runs `action` at once when a cancel already won.
  func onCancel(_ action: @escaping () -> Void) {
    lock.lock()
    stop = action
    lock.unlock()
    if isCancelled { action() }
  }

  func record(status code: Int) {
    lock.lock()
    status = Double(code)
    lock.unlock()
  }

  func record(resumeData data: String) {
    lock.lock()
    resume = data
    lock.unlock()
  }

  func rejection(for error: Error) -> FileSystemError {
    isCancelled ? FileSystemError(.cancelled, "Transfer was cancelled") : FileSystemError.convert(error)
  }

  static func of(_ operation: any HybridTransferOperationSpec) throws -> HybridTransferOperation {
    guard let transfer = operation as? HybridTransferOperation else {
      throw FileSystemError(.invalidArgument, "Invalid transfer operation")
    }
    return transfer
  }

  var isCancelled: Bool { (try? cancellation.requireActive()) == nil }
}
