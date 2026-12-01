import Foundation
import NitroModules

/// The hidden operation of one transfer. Cancel and commit make one terminal choice (ADR-0001);
/// a cancel that wins also stops the running URLSession task. A rejection reaches JS as a message
/// only, so the HTTP status and resume data it carries are recorded here for the JS wrapper.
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

  /// Cancels unless the transfer already ended, and stops the running task when the cancel wins.
  /// - Returns: Whether this cancel won.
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

  /// Stops the running task when a cancel wins; runs `action` at once when one already has.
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

  /// The error a transfer rejects with: `cancelled` when a cancel won, otherwise `error` itself.
  func rejection(for error: Error) -> FileSystemError {
    isCancelled ? FileSystemError(.cancelled, "Transfer was cancelled") : FileSystemError.convert(error)
  }

  /// The operation a JS transfer passed in, or `invalidArgument` for anything else.
  static func of(_ operation: any HybridTransferOperationSpec) throws -> HybridTransferOperation {
    guard let transfer = operation as? HybridTransferOperation else {
      throw FileSystemError(.invalidArgument, "Invalid transfer operation")
    }
    return transfer
  }

  /// Whether a cancel won.
  var isCancelled: Bool { (try? cancellation.requireActive()) == nil }
}
