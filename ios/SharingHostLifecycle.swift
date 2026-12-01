import UIKit

/// The app's move to the background, as sharing sees it. UIKit's
/// `didEnterBackgroundNotification` and `SharingTestHooks.simulateBackground()` both enter
/// through `enteredBackground()`, so a Harness case drives the same native path as a real
/// Home press. The observer is registered once, from any thread (NotificationCenter is
/// thread-safe), and runs on main.
enum SharingHostLifecycle {
  private static let observer = NotificationCenter.default.addObserver(
    forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
  ) { _ in enteredBackground() }

  /// Registers the observer. Call before relying on a background event.
  static func observe() { _ = observer }

  /// Main-only. Starts a simulated background and, unless one was already in effect,
  /// runs the background observers.
  static func simulateBackground() {
    observe()
    if SharingTestSeams.shared.beginSimulatedBackground() { enteredBackground() }
  }

  /// Main-only. Ends a simulated background.
  static func simulateForeground() {
    _ = SharingTestSeams.shared.endSimulatedBackground()
  }

  /// Main-only: the app went to the background, really or simulated.
  private static func enteredBackground() {
    SharingTestSeams.shared.appEnteredBackground()
  }
}
