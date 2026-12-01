import UIKit

extension UIView {
  /// A one-point rect at the bottom centre of the safe area. Share sheets and
  /// pickers presented as popovers on iPad anchor here so the popover reads as a
  /// bottom sheet without an arrow, whatever the current orientation.
  var fileSystemPopoverAnchor: CGRect {
    let area = bounds.inset(by: safeAreaInsets)
    return CGRect(x: area.midX, y: max(area.minY, area.maxY - 1), width: 1, height: 1)
  }
}
