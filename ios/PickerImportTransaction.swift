import Darwin
import Foundation

/// One batch is built under staging and published with one same-volume rename.
/// Only this worker mutates the transaction; cancellation changes the operation.
final class PickerImportTransaction {
  private let id: String
  private let staging: URL
  private let destination: URL
  private var published = false
  private var discarded = false

  init() throws {
    let id = UUID().uuidString.lowercased()
    self.id = id
    staging = try PickerImportStore.shared.begin(id)
    destination = PickerImportStore.shared.published.appendingPathComponent(id, isDirectory: true)
  }

  deinit {
    discard()
    PickerImportStore.shared.end(id)
  }

  /// Removes unpublished staging now. Idempotent. The transaction never leaves its
  /// worker queue. On cleanup failure its staging directory is the durable retry
  /// record; the caller keeps the original error.
  func discard() {
    guard !published, !discarded else { return }
    discarded = true
    let staging = staging
    try? PickerTestSeams.shared.cleanup { try FileManager.default.removeItem(at: staging) }
  }

  func copy(_ source: URL, named name: String, operation: HybridPickerOperation) throws -> FileSystemAccessSnapshot {
    try operation.requireRunning()
    let childID = UUID().uuidString.lowercased()
    let directory = staging.appendingPathComponent(childID, isDirectory: true)
    guard mkdir(directory.path, mode_t(0o700)) == 0 else {
      throw FileSystemError.posix("Create picker file directory")
    }
    let output = try directory.fileSystemChild(name, isDirectory: false)
    try PickerCopyIO.copy(source, to: output, operation: operation)
    let finalDirectory = destination.appendingPathComponent(childID, isDirectory: true)
    return FileSystemAccessSnapshot(try finalDirectory.fileSystemChild(name, isDirectory: false))
  }

  /// Called only by HybridPickerOperation.commit under its terminal lock.
  func publish() throws {
    guard renamex_np(staging.path, destination.path, UInt32(RENAME_EXCL)) == 0 else {
      throw FileSystemError.posix("Publish picker import")
    }
    published = true
  }
}
