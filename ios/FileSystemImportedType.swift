/// Authoritative when present; a nil MIME means unknown, not leave to infer one from the name.
struct FileSystemImportedType: Sendable {
  let mimeType: String?
}
