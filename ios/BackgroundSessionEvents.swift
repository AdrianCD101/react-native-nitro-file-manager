import Foundation

/// The one receiver of the app delegate's background session events. It hands each event to
/// the downloads or the uploads by the session's identifier, so neither replaces the other as
/// the receiver of `NitroFileManagerBackgroundEvents`. That class finds it by its Objective-C
/// name when an event arrives before any Swift ran, as in a background launch that runs no JS.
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

  /// Makes sure the receiver is registered.
  @objc(registerReceiver)
  static func register() { _ = registered }
}
