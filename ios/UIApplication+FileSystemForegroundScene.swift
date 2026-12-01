import UIKit

extension UIApplication {
  /// Whether any connected window scene is foreground-active. False in the background and
  /// while the app is inactive (app switcher, Control Center), which JS sees as an `AppState`
  /// other than `active`. Main thread only.
  var hasFileSystemForegroundScene: Bool {
    connectedScenes.contains { $0 is UIWindowScene && $0.activationState == .foregroundActive }
  }
}
