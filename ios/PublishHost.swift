import Foundation

/// Reject invisible Documents copies instead of reporting a save the user cannot find.
enum PublishHost {
  static func requireVisibleDocuments() throws {
    let missing = PublishTestSeams.shared.takeMissingKey()?.stringValue
    for key in ["UIFileSharingEnabled", "LSSupportsOpeningDocumentsInPlace"] {
      guard key != missing, Bundle.main.object(forInfoDictionaryKey: key) as? Bool == true else {
        throw FileSystemError(.permissionDenied, "Publish requires \(key) = true in the host Info.plist")
      }
    }
  }
}
