import Foundation

/// One prepared copy inside the retained batch. The URL itself is handed to the share sheet
/// as an activity item: recipients read the durable batch file, kept alive by the retention
/// lease, and the system mediates access. A custom `NSItemProvider` file representation was
/// tried and abandoned: consumers such as Save to Files request a copy, and Foundation deletes
/// that temporary copy as soon as the load completion returns, before the activity opens it.
/// Why copies are made and how long they are kept: docs/adr/0009 and docs/adr/0012.
struct SharingAttachment: Sendable {
  let url: URL
  let mimeType: String?
}
