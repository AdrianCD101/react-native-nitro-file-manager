import Foundation

/// Owned only by one HybridPicker. Workers/operations do not keep it alive.
/// This lifetime gates pending picks, independently of process-wide file leases.
final class PickerRuntimeLifetime: @unchecked Sendable {
  private let lock = NSLock()
  private var active = true
  private var operations: [ObjectIdentifier: WeakBox<HybridPickerOperation>] = [:]

  var isActive: Bool {
    lock.lock()
    defer { lock.unlock() }
    return active
  }

  func track(_ operation: HybridPickerOperation) throws {
    lock.lock()
    guard active else {
      lock.unlock()
      throw FileSystemError(.cancelled, "The picker runtime has ended")
    }
    operations = operations.filter { $0.value.value != nil }
    operations[ObjectIdentifier(operation)] = WeakBox(operation)
    lock.unlock()
  }

  func untrack(_ operation: HybridPickerOperation) {
    lock.lock()
    operations.removeValue(forKey: ObjectIdentifier(operation))
    lock.unlock()
  }

  /// Lock order is runtime -> operation. The only I/O permitted inside is the
  /// prepared local publication rename. No provider work or Promise callbacks.
  func commitIfActive(_ commit: () -> Bool) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard active else { return false }
    return commit()
  }

  func invalidate() {
    lock.lock()
    active = false
    let pending = operations.values.compactMap { $0.value }
    operations.removeAll()
    lock.unlock()
    for operation in pending { try? operation.cancel() }
  }
}
