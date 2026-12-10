import Darwin
import Foundation

/// Moved beside the destination under a partial name, then swapped in by one rename (ADR-0018).
/// The system deletes its file when the delegate call returns, so this runs inside that call.
enum BackgroundDownloadPlacement {
  /// A failure before the arbiter commits keeps nothing; after it, the complete file stays beside
  /// the destination and the error names it.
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

  /// A Directory's name comes from the reply, so it is checked here, not before the request.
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

  private static func move(_ temporary: URL, into partial: DownloadPartialFile) throws {
    let staged = try partial.folder.url.fileSystemChild(partial.partialName, isDirectory: false)
    try partial.folder.withAccess { _ in
      if Darwin.rename(temporary.path, staged.path) == 0 { return }
      guard errno == EXDEV else { throw FileSystemError.posix("Move downloaded file") }
      try FileManager.default.copyItem(at: temporary, to: staged)
    }
  }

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
