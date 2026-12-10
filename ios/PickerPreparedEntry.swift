import Foundation

/// Keeps the source's MIME metadata, for safe provider names with no extension.
struct PickerPreparedEntry: Sendable {
  let snapshot: FileSystemAccessSnapshot
  let importedType: FileSystemImportedType?
}
