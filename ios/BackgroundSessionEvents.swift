import Foundation

/// The one receiver of the app delegate's background session events. It hands each event to
/// the downloads or the uploads by the session's identifier, so neither replaces the other as
/// the receiver of `NitroFileManagerBackgroundEvents`.
enum BackgroundSessionEvents {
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

  /// Makes sure the receiver is registered.
  static func register() { _ = registered }
}
