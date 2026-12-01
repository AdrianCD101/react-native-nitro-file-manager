import Darwin
import Foundation

/// Owns a temporary copy and pins its current parent through publication and cleanup.
final class PublishStagedFile {
  /// The current parent, initially the app's temporary directory on the Documents volume.
  private var parent: FileSystemDescriptor
  /// The owned entry's current name within its pinned parent.
  private var name: String
  /// Whether exclusive creation succeeded, so cleanup never removes an unowned entry.
  private var created = false

  /// Pins the app's temporary directory and chooses a unique staging name.
  init() throws {
    parent = try FileSystemDirectIO.openDirectory(FileManager.default.temporaryDirectory)
    name = "nfm-publish-\(UUID().uuidString)"
  }

  /// Releases the pinned parent; successful published copies belong to the caller.
  deinit { try? parent.close() }

  /// Streams into a private, exclusively created file and closes it before returning.
  /// The one-shot hold parks after the first complete chunk has been written.
  func copyContents(from input: FileSystemDescriptor, operation: HybridPublishOperation) throws {
    try operation.requireActive()
    let output = FileSystemDescriptor(rawValue: openat(
      parent.rawValue, name, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, mode_t(0o600)))
    guard output.rawValue >= 0 else { throw FileSystemError.posix("Create publish staging file") }
    created = true
    var hold = FirstStepHoldSeam.publish.takeHold()
    try FileSystemFileIO.closing(output) { output in
      try FileSystemCopyIO.copyContents(from: input, to: output, checkActive: operation.requireActive) { _ in
        let current = hold
        hold = nil
        try current?.park()
        try operation.requireActive()
      }
    }
  }

  /// Atomically moves the complete copy without overwriting, retrying clashes at the move.
  /// The destination parent stays pinned so a late cancellation removes the same entry.
  func move(into destination: FileSystemDescriptor, named requestedName: String,
    operation: HybridPublishOperation) throws -> String {
    let pinned = FileSystemDescriptor(rawValue: dup(destination.rawValue))
    guard pinned.rawValue >= 0 else { throw FileSystemError.posix("Pin publish destination") }
    var transferred = false
    defer { if !transferred { try? pinned.close() } }
    var index = 0
    while true {
      try operation.requireActive()
      let chosen = try PublishName.candidate(requestedName, index: index)
      if renameatx_np(parent.rawValue, name, pinned.rawValue, chosen, UInt32(RENAME_EXCL)) == 0 {
        try? parent.close()
        parent = pinned
        name = chosen
        transferred = true
        return chosen
      }
      let failure = errno
      guard failure == EEXIST else { throw FileSystemError.posix("Move published file", errno: failure) }
      index += 1
    }
  }

  /// Removes the staged or moved entry, appending cleanup failures to the original error.
  /// Captures errno immediately so message construction cannot change the reported failure.
  func removingCopy(after error: Error) -> Error {
    guard created else { return error }
    if unlinkat(parent.rawValue, name, 0) == 0 { return error }
    let failure = errno
    guard failure != ENOENT else { return error }
    return FileSystemError.convert(error).appendingCleanupFailure(
      FileSystemError.posix("Remove publish copy", errno: failure), label: "publish cleanup failed")
  }
}
