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

  /// UIKit calls this on the app delegate only. The library listens for the notification, so the
  /// app needs no import of the module.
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
