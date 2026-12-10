import UIKit

extension UIViewController {
  /// Completion is the only acceptance signal (up to a second late on iOS 26); `accepted` runs
  /// once, false after `decisionTimeout`, and a presentation appearing later is dismissed at once.
  @MainActor
  func fileSystemPresent(_ controller: UIViewController,
    decisionTimeout: TimeInterval = 10,
    accepted: @escaping @MainActor (Bool) -> Void,
    completion: @escaping @MainActor () -> Void) {
    var decision: Bool?
    let decide: @MainActor (Bool) -> Void = { outcome in
      guard decision == nil else { return }
      decision = outcome
      accepted(outcome)
    }
    present(controller, animated: true) { [weak controller] in
      if decision == false { controller?.dismiss(animated: false) }
      decide(true)
      completion()
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + decisionTimeout) { decide(false) }
  }
}
