import Foundation

/// A load abandoned before its handler runs copies nothing, so an abort never waits on iCloud; a
/// started copy is waited for, so cleanup never races it (ADR-0021).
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

  /// Called from Apple's load handler.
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

  /// Returns false once the handler has started.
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

  /// Import worker only.
  func wait() throws -> PickerPreparedEntry {
    done.wait()
    lock.lock()
    defer { lock.unlock() }
    guard let outcome else { throw FileSystemError(.cancelled, "The picker was cancelled") }
    return try outcome.get()
  }
}
