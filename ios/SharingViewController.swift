import UIKit

final class SharingViewController: UIActivityViewController {
  var didDismiss: (() -> Void)?

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed || presentingViewController == nil { didDismiss?() }
  }
}
