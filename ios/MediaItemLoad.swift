import Foundation

/// One photo picker item's load, shared by the waiting import worker, Apple's load handler and
/// cancellation. A load abandoned before its handler runs copies nothing, so an abort never
/// waits for a stalled iCloud download; a copy that has already started is waited for, so the
/// import's cleanup never races it (ADR-0021).
final class MediaItemLoad: @unchecked Sendable {
  private enum State {
    case loading
    case copying
    case abandoned
    case finished
  }

  private let lock = NSLock()
  private let done = DispatchSemaphore(value: 0)
  private var state = State.loading
  private var outcome: Result<PickerPreparedEntry, Error>?

  /// Apple's load handler: runs `copy` unless the load was abandoned first.
  func finish(_ copy: () throws -> PickerPreparedEntry) {
    lock.lock()
    guard state == .loading else {
      lock.unlock()
      return
    }
    state = .copying
    lock.unlock()
    let result = Result { try copy() }
    lock.lock()
    state = .finished
    outcome = result
    lock.unlock()
    done.signal()
  }

  /// Cancellation: stops waiting for a load whose handler has not started. Returns whether it did.
  @discardableResult
  func abandon() -> Bool {
    lock.lock()
    guard state == .loading else {
      lock.unlock()
      return false
    }
    state = .abandoned
    lock.unlock()
    done.signal()
    return true
  }

  /// Blocks the import worker until the item is copied, fails, or is abandoned.
  func wait() throws -> PickerPreparedEntry {
    done.wait()
    lock.lock()
    defer { lock.unlock() }
    guard let outcome else { throw FileSystemError(.cancelled, "The picker was cancelled") }
    return try outcome.get()
  }
}
