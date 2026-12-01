import Darwin
import Foundation

/// JS arms a one-shot unsupported swap; the copy worker claims it at replacement.
final class CopySwapFaultSeam: @unchecked Sendable {
  static let shared = CopySwapFaultSeam()
  // JS arms/resets while a file worker swaps, so this flag needs a short shared lock.
  private let lock = NSLock()
  private var armed = false

  /// Makes the next directory swap report ENOTSUP without touching either tree.
  func arm() {
    lock.lock()
    armed = true
    lock.unlock()
  }

  /// Clears an unclaimed fault without affecting a swap already in progress.
  func reset() {
    lock.lock()
    armed = false
    lock.unlock()
  }

  /// Attempts the real swap unless the worker claims the one-shot fault.
  func swap(in parent: FileSystemDescriptor, staged: String, destination: String) -> Int32 {
    lock.lock()
    let forceUnsupported = armed
    armed = false
    lock.unlock()
    if forceUnsupported {
      errno = ENOTSUP
      return -1
    }
    return renameatx_np(parent.rawValue, staged, parent.rawValue, destination, UInt32(RENAME_SWAP))
  }
}
