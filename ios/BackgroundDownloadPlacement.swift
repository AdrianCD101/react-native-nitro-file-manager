import Darwin
import Foundation

/// Puts the file the system finished in place by `download`'s rules: moved beside the
/// destination under a partial name, then swapped in by one rename (ADR-0018). The system
/// deletes its own file when the delegate call returns, so this runs inside that call.
enum BackgroundDownloadPlacement {
  /// Moves `temporary` to the destination of `record` and returns where it is.
  /// - Parameters:
  ///   - temporary: The file the system hands over in `didFinishDownloadingTo`.
  ///   - arbiter: Commits at the point of no return; a cancel that won before it throws here.
  /// - Throws: `cancelled` after a cancel, or the destination's problem. A failure before the
  ///   commit keeps nothing. A failure after it never deletes the complete file: it stays
  ///   beside the destination and the error names it.
  static func place(
    _ temporary: URL, for record: StoredBackgroundDownload, reply: HTTPURLResponse,
    arbiter: HybridTransferOperation
  ) throws -> FileSystemAccessSnapshot {
    let partial = try partialFile(for: record, reply: reply)
    try arbiter.requireActive()
    try move(temporary, into: partial)
    do {
      try partial.install(overwrite: record.overwrite, operation: arbiter)
    } catch {
      throw afterFailedInstall(error, of: partial)
    }
    return try partial.destination()
  }

  /// The destination's folder and name: exact for a File, named by the reply for a Directory,
  /// whose name is checked here because no request could check it before.
  private static func partialFile(
    for record: StoredBackgroundDownload, reply: HTTPURLResponse
  ) throws -> DownloadPartialFile {
    let destination = try record.destinationSnapshot()
    guard record.destinationIsDirectory else {
      return try DownloadPartialFile(
        folder: destination.at(destination.url.deletingLastPathComponent()),
        name: destination.url.lastPathComponent, partialName: DownloadPartialFile.newPartialName())
    }
    let name = reply.fileSystemDownloadName
    try FileSystemEntryName.validate(name)
    let partial = try DownloadPartialFile(
      folder: destination, name: name, partialName: DownloadPartialFile.newPartialName())
    try partial.checkDestination(overwrite: record.overwrite)
    return partial
  }

  /// One rename when the system's file is on the destination's volume, else a copy.
  private static func move(_ temporary: URL, into partial: DownloadPartialFile) throws {
    let staged = try partial.folder.url.fileSystemChild(partial.partialName, isDirectory: false)
    try partial.folder.withAccess { _ in
      if Darwin.rename(temporary.path, staged.path) == 0 { return }
      guard errno == EXDEV else { throw FileSystemError.posix("Move downloaded file") }
      try FileManager.default.copyItem(at: temporary, to: staged)
    }
  }

  /// Before the commit the staged file is removed. After it, it is kept and named in the error.
  private static func afterFailedInstall(_ error: Error, of partial: DownloadPartialFile) -> FileSystemError {
    let failure = FileSystemError.convert(error)
    guard partial.committed else {
      try? partial.discard()
      return failure
    }
    try? partial.closeSink()
    return FileSystemError(
      failure.code, "\(failure.message); completed download retained as '\(partial.partialName)'")
  }
}
