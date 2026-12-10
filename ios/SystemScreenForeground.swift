import UIKit

/// Every system screen (picker, share sheet, open-with menu) requires the foreground (ADR-0002).
@MainActor
enum SystemScreenForeground {
  /// A foreground scene without a usable window is not covered here; presenters reject `unknown`.
  static func require() throws {
    // Test seam: a simulated background has no foreground scene, as a real one has none.
    guard !SharingTestSeams.shared.backgroundSimulated, UIApplication.shared.hasFileSystemForegroundScene else {
      throw FileSystemError(.notForeground, "The app must be in the foreground; wait for AppState 'active'")
    }
  }
}
