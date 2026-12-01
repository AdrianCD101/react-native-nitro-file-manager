import Foundation

/// Root-owned lifetime. The lock protects root invalidation against JS creation
/// and worker checkpoints; operations retain it weakly, never keeping a runtime alive.
final class SharingRuntimeLifetime: @unchecked Sendable {
  private let lock = NSLock()
  private var active = true
  private var operations: [UUID: WeakBox<HybridSharingOperation>] = [:]

  var isActive: Bool {
    lock.lock()
    defer { lock.unlock() }
    return active
  }

  func track(_ operation: HybridSharingOperation) throws {
    lock.lock()
    defer { lock.unlock() }
    guard active else { throw FileSystemError(.cancelled, "The sharing runtime has ended") }
    operations = operations.filter { $0.value.value != nil }
    operations[operation.token] = WeakBox(operation)
  }

  func invalidate() {
    lock.lock()
    active = false
    let pending = operations.values.compactMap { $0.value }
    operations.removeAll()
    lock.unlock()
    for operation in pending { operation.abandon() }
  }
}
