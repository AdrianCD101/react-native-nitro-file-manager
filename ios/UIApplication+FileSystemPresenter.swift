import UIKit

extension UIApplication {
  /// The view controller to present system UI from: the key window's root, then
  /// whatever it has presented on top. Main thread only.
  var fileSystemPresenter: UIViewController? {
    let windows = connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .flatMap(\.windows)
      .filter { $0.isKeyWindow }
    guard windows.count == 1 else { return nil }
    var controller = windows[0].rootViewController
    while let presented = controller?.presentedViewController {
      controller = presented
    }
    return controller
  }
}
