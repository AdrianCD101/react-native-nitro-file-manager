import Foundation

/// Routes by session identifier so neither side replaces the other as receiver. The ObjC name lets
/// `NitroFileManagerBackgroundEvents` find it before any Swift ran, as in a launch with no JS.
@objc(NitroFileManagerBackgroundSessionEvents)
final class BackgroundSessionEvents: NSObject {
  /// Registers the receiver once; events posted before it are drained to it.
  private static let registered: Void = {
    NitroFileManagerBackgroundEvents.setReceiver { identifier, completionHandler in
      if identifier == BackgroundUploadSession.identifier {
        BackgroundUploads.shared.handleEvents(for: identifier, completionHandler: completionHandler)
      } else {
        BackgroundDownloads.shared.handleEvents(for: identifier, completionHandler: completionHandler)
      }
    }
  }()

  private override init() {}

  @objc(registerReceiver)
  static func register() { _ = registered }
}
