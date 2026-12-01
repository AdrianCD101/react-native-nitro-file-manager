import UIKit

extension UIViewController {
  /// Presents `controller` and reports whether UIKit accepted the presentation.
  ///
  /// UIKit documents that `presentingViewController` and `presentedViewController`
  /// are updated "upon completion of a modal presentation", not when
  /// `present(_:animated:)` returns. System pickers and share sheets are remote view
  /// controllers, so on iOS 26 that completion arrives up to about a second later,
  /// once their service has connected. The completion handler is therefore the only
  /// documented success signal; a decline is reported only when it has not fired
  /// within `decisionTimeout`, so a presentation that never happens cannot hold the
  /// presentation gate forever.
  ///
  /// `accepted` runs exactly once. `completion` mirrors UIKit's own completion and
  /// only runs when the presentation actually happened. A presentation reported as
  /// declined that still appears afterwards is dismissed without animation so it
  /// can never outlive the request that owned it.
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
