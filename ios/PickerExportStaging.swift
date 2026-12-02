import Darwin
import Foundation

/// A renamed copy offered to the export chooser when `suggestedName` differs from
/// the source basename, so both platforms propose the same filename. Lives in the
/// import store's staging area under a fresh ID and is removed when the request ends;
/// abandoned copies are swept by a later import like any other staging directory.
/// Unchecked because one owner at a time holds it: the request hands it from queue
/// to queue and only the last holder calls `discard()`.
final class PickerExportStaging: @unchecked Sendable {
  private let id: String
  private let directory: URL
  let url: URL

  init(copying source: FileSystemAccessSnapshot, named name: String, operation: HybridPickerOperation) throws {
    let id = UUID().uuidString.lowercased()
    self.id = id
    directory = try PickerImportStore.shared.begin(id)
    do {
      url = try directory.fileSystemChild(name, isDirectory: false)
      try PickerCoordinatedRead.perform(source) { readable in
        try PickerCopyIO.copy(readable, to: url, operation: operation)
      }
    } catch {
      try? FileManager.default.removeItem(at: directory)
      PickerImportStore.shared.end(id)
      throw error
    }
  }

  private var discarded = false

  /// Removes the staged copy and releases its ID. Idempotent; `deinit` is the
  /// fallback for requests that never reach `discard()` explicitly.
  func discard() {
    guard !discarded else { return }
    discarded = true
    try? FileManager.default.removeItem(at: directory)
    PickerImportStore.shared.end(id)
  }

  deinit { discard() }
}
