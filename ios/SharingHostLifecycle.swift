import UIKit

/// Real and simulated backgrounds both enter through `enteredBackground()`, so a Harness case
/// drives a Home press's native path. NotificationCenter is thread-safe; the observer runs on main.
enum SharingHostLifecycle {
  private static let observer = NotificationCenter.default.addObserver(
    forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
  ) { _ in enteredBackground() }

  /// Call before relying on a background event.
  static func observe() { _ = observer }

  /// Main only. Runs the observers unless a simulation was already in effect.
  static func simulateBackground() {
    observe()
    if SharingTestSeams.shared.beginSimulatedBackground() { enteredBackground() }
  }

  /// Main only.
  static func simulateForeground() {
    _ = SharingTestSeams.shared.endSimulatedBackground()
  }

  /// Main only.
  private static func enteredBackground() {
    SharingTestSeams.shared.appEnteredBackground()
  }
}
