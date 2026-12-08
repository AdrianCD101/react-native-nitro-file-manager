import Foundation

/// Test-only, process-wide record of open-in delegate callbacks, in arrival order.
/// Sessions append on the main thread; `HybridSharingTestHooks` reads from the JS thread.
/// It records only while the test hooks have turned recording on, so it stays empty in apps.
final class OpenInCallbackLog: @unchecked Sendable {
  static let shared = OpenInCallbackLog()
  private let lock = NSLock()
  private var entries: [OpenInCallback] = []
  private var recording = false

  /// Whether callbacks are kept. Turning it off drops those kept.
  var isRecording: Bool {
    get {
      lock.lock(); defer { lock.unlock() }
      return recording
    }
    set {
      lock.lock(); defer { lock.unlock() }
      recording = newValue
      if !newValue { entries.removeAll() }
    }
  }

  func record(_ entry: OpenInCallback) {
    lock.lock(); defer { lock.unlock() }
    guard recording else { return }
    entries.append(entry)
  }

  var all: [OpenInCallback] {
    lock.lock(); defer { lock.unlock() }
    return entries
  }

  func clear() {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll()
  }
}
