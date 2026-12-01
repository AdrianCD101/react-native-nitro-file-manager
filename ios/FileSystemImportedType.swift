/// Presence means import metadata is authoritative. A nil MIME means explicitly
/// unknown, rather than permission to infer a different type from the filename.
struct FileSystemImportedType: Sendable {
  let mimeType: String?
}
