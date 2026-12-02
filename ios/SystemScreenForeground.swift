import UIKit

/// The check every system screen (picker, share sheet, open-with menu) makes before it is
/// presented: the app must be the foreground app (ADR-0002).
@MainActor
enum SystemScreenForeground {
  /// Throws `notForeground` unless a window scene is foreground-active. Main only.
  ///
  /// No foreground scene is a state the caller can recover from by waiting for `AppState`
  /// `active`, as on Android. A foreground scene without a usable window is not covered here;
  /// each presenter rejects that with `unknown`.
  static func require() throws {
    // Test seam: a simulated background has no foreground scene, as a real one has none.
    guard !SharingTestSeams.shared.backgroundSimulated, UIApplication.shared.hasFileSystemForegroundScene else {
      throw FileSystemError(.notForeground, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
