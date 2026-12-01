import Foundation

/// Test-only overrides for background uploads, set through `NetworkTestHooks`. The simulated
/// background app is shared with downloads, in `BackgroundDownloadSeams`.
enum BackgroundUploadSeams {
  private static let lock = NSLock()
  private static var reportsUnsupported = false

  /// Report this device as one without background uploads, as Android below API 34 is.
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

  /// Ends the upload override and the shared simulated background app.
  static func reset() {
    unsupported = false
    BackgroundDownloadSeams.backgroundSimulated = false
  }
}
