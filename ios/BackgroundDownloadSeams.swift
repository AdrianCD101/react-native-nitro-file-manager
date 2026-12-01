import Foundation

/// Test-only overrides for background downloads, set through `NetworkTestHooks`.
enum BackgroundDownloadSeams {
  private static let lock = NSLock()
  private static var reportsUnsupported = false
  private static var simulatesBackground = false

  /// Report this device as one without background downloads, as Android below API 34 is.
  static var unsupported: Bool {
    get {
      lock.lock()
      defer { lock.unlock() }
      return reportsUnsupported
    }
    set {
      lock.lock()
      reportsUnsupported = newValue
      lock.unlock()
    }
  }

  /// Behave as if the app were not the foreground app.
  static var backgroundSimulated: Bool {
    get {
      lock.lock()
      defer { lock.unlock() }
      return simulatesBackground
    }
    set {
      lock.lock()
      simulatesBackground = newValue
      lock.unlock()
    }
  }

  static func reset() {
    lock.lock()
    reportsUnsupported = false
    simulatesBackground = false
    lock.unlock()
  }
}
