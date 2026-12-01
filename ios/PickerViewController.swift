import UIKit

/// UIKit's selection delegate can run before dismissal ends. The UI slot is
/// released only by an actual disappearance/dismissal completion, never selection.
final class PickerViewController: UIDocumentPickerViewController {
  var didDismiss: (() -> Void)?

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed || presentingViewController == nil { didDismiss?() }
  }
}
