import Foundation

/// The worker's prepared result retains both access and the source's available
/// MIME metadata, including files whose safe provider name has no extension.
struct PickerPreparedEntry: Sendable {
  let snapshot: FileSystemAccessSnapshot
  let importedType: FileSystemImportedType?
}
