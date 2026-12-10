import Foundation

/// The URL is the activity item. A custom `NSItemProvider` failed: Foundation deletes the copy
/// Save to Files requests before the activity opens it. Copies and retention: ADR 0009, ADR 0012.
struct SharingAttachment: Sendable {
  let url: URL
  let mimeType: String?
}
