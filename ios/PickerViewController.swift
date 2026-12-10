import UIKit

/// Selection can arrive before dismissal ends, so only a real disappearance frees the UI slot.
final class PickerViewController: UIDocumentPickerViewController {
  var didDismiss: (() -> Void)?

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed || presentingViewController == nil { didDismiss?() }
  }
}
