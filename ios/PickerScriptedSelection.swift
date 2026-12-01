import Foundation

/// A one-shot chooser substitute, including remote delegate delivery after disappearance.
enum PickerScriptedSelection: Sendable {
  case immediate([URL])
  case afterDisappearance([URL], callbackDelay: TimeInterval)

  /// Make a selection that answers without constructing a picker session.
  static func makeImmediate(uris: [String]) throws -> PickerScriptedSelection {
    .immediate(try fileURLs(from: uris))
  }

  /// Make a disappearance followed by a delayed selection; no URLs means no delegate callback.
  static func makeAfterDisappearance(uris: [String], callbackDelayMs: Double) throws -> PickerScriptedSelection {
    guard callbackDelayMs.isFinite, callbackDelayMs > 0 else {
      throw FileSystemError(.invalidArgument, "callbackDelayMs must be a positive number")
    }
    return .afterDisappearance(try fileURLs(from: uris), callbackDelay: callbackDelayMs / 1000)
  }

  private static func fileURLs(from uris: [String]) throws -> [URL] {
    try uris.map { uri in
      guard let url = URL(string: uri), url.isFileURL else {
        throw FileSystemError(.invalidArgument, "Scripted selections must be file:// URLs")
      }
      return url
    }
  }
}
