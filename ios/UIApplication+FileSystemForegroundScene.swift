import UIKit

extension UIApplication {
  /// Also false while inactive (app switcher, Control Center), matching `AppState`. Main only.
  var hasFileSystemForegroundScene: Bool {
    connectedScenes.contains { $0 is UIWindowScene && $0.activationState == .foregroundActive }
  }
}
