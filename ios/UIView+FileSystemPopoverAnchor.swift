import UIKit

extension UIView {
  /// iPad popovers anchor at this bottom-centre point so they read as an arrowless bottom sheet.
  var fileSystemPopoverAnchor: CGRect {
    let area = bounds.inset(by: safeAreaInsets)
    return CGRect(x: area.midX, y: max(area.minY, area.maxY - 1), width: 1, height: 1)
  }
}
