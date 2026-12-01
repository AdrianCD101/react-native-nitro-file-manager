import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    HarnessControlNameFixture.seed()
    return true
  }

  /// Hands finished background downloads to react-native-nitro-file-manager. The library
  /// listens for this notification, so the app needs no import of the module. UIKit calls
  /// this on the app delegate only, never on a scene delegate.
  func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    NotificationCenter.default.post(
      name: Notification.Name("NitroFileManagerBackgroundSessionEvents"),
      object: identifier,
      userInfo: ["completionHandler": completionHandler]
    )
  }
}
