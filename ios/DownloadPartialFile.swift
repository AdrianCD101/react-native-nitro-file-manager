import Darwin
import Foundation

/// A download's destination and the partial file beside it, reached through their folder's
/// descriptor, which stays open until the download settles. The body goes to the partial file,
/// which is swapped in by one rename when complete (ADR-0018). Names reach the filesystem as
/// given, so a Unicode name keeps its form. Used only on the transfer's delegate queue.
final class DownloadPartialFile {
  /// The name prefix of every partial file.
  static let partialPrefix = ".nfm-download-"

  let folder: FileSystemAccessSnapshot
  /// The destination's name in the folder.
  let name: String
  let partialName: String
  private let directory: FileSystemDescriptor
  private var sink: FileSystemDescriptor?
  /// True once `install` has passed the point of no return. A failure after that never removes the
  /// partial file, which may be the only complete copy left.
  private(set) var committed = false

  /// Opens `folder`. A missing folder is `notFound`.
  init(folder: FileSystemAccessSnapshot, name: String, partialName: String) throws {
    self.folder = folder
    self.name = name
    self.partialName = partialName
    // Each errno is read inside its access closure: ending scoped access can overwrite it.
    let descriptor = try folder.withAccess { url in
      let descriptor = Darwin.open(url.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
      guard descriptor >= 0 else { throw FileSystemError.posix("Open download folder") }
      return descriptor
    }
    directory = FileSystemDescriptor(rawValue: descriptor)
  }

  deinit {
    try? sink?.close()
    try? directory.close()
  }

  /// Checks a File destination before any request: its folder must exist, and what occupies it
  /// must be allowed. See `checkDestination(overwrite:)`.
  static func checkDestination(_ destination: FileSystemAccessSnapshot, overwrite: Bool) throws {
    let folder = destination.at(destination.url.deletingLastPathComponent())
    try DownloadPartialFile(folder: folder, name: destination.url.lastPathComponent, partialName: newPartialName())
      .checkDestination(overwrite: overwrite)
  }

  /// Deletes the partial file resume data names. Nothing happens when it, or its folder, is gone.
  static func discard(_ data: DownloadResumeData) throws {
    try data.folderSnapshot().withAccess { folder in
      let partial = try folder.fileSystemChild(data.partialName, isDirectory: false)
      guard Darwin.unlink(partial.path) == 0 || errno == ENOENT else {
        throw FileSystemError.posix("Remove partial file")
      }
    }
  }

  /// A new partial file name for a download that has none yet.
  static func newPartialName() -> String { partialPrefix + UUID().uuidString }

  /// The destination's URL, for the file the download resolves with.
  func destination() throws -> FileSystemAccessSnapshot {
    folder.at(try folder.url.fileSystemChild(name, isDirectory: false))
  }

  /// `isADirectory` for a folder in the way, `alreadyExists` for a file without `overwrite`.
  func checkDestination(overwrite: Bool) throws {
    guard let value = try status(of: name) else { return }
    if value.st_mode & S_IFMT == S_IFDIR {
      throw FileSystemError(.isADirectory, "A folder occupies the download destination")
    }
    if !overwrite { throw FileSystemError(.alreadyExists, "The download destination already exists") }
  }

  /// The partial file's length, or nil when it is gone.
  func partialLength() throws -> Int64? {
    try status(of: partialName).map { Int64($0.st_size) }
  }

  /// Opens the partial file for the body: appended to when `continuing`, else emptied or created.
  func open(continuing: Bool) throws {
    let flags = continuing ? O_WRONLY | O_APPEND : O_WRONLY | O_CREAT | O_TRUNC
    let descriptor = try folder.withAccess { _ in
      let descriptor = openat(directory.rawValue, partialName, flags | O_CLOEXEC, mode_t(0o644))
      guard descriptor >= 0 else { throw FileSystemError.posix("Open partial file") }
      return descriptor
    }
    sink = FileSystemDescriptor(rawValue: descriptor)
  }

  func write(_ data: Data) throws {
    guard let sink else { throw FileSystemError(.ioError, "The partial file is not open") }
    try data.withUnsafeBytes { try Self.write($0, to: sink) }
  }

  /// Writes every byte, retrying interrupted writes.
  private static func write(_ bytes: UnsafeRawBufferPointer, to sink: FileSystemDescriptor) throws {
    guard let base = bytes.baseAddress else { return }
    var offset = 0
    while offset < bytes.count {
      let written = Darwin.write(sink.rawValue, base + offset, bytes.count - offset)
      guard written >= 0 || errno != EINTR else { continue }
      guard written >= 0 else { throw FileSystemError.posix("Write partial file") }
      guard written > 0 else { throw FileSystemError(.ioError, "Write made no progress") }
      offset += written
    }
  }

  /// Closes the partial file; `close` is where some filesystems report a failed write.
  func closeSink() throws {
    let current = sink
    sink = nil
    try current?.close()
  }

  /// Swaps the complete partial file in by one rename that never replaces a file without
  /// `overwrite`. `operation` commits first: the rename is the point of no return.
  func install(overwrite: Bool, operation: HybridTransferOperation) throws {
    try closeSink()
    try operation.commit()
    committed = true
    let flags = overwrite ? 0 : UInt32(RENAME_EXCL)
    try folder.withAccess { _ in
      guard renameatx_np(directory.rawValue, partialName, directory.rawValue, name, flags) == 0 else {
        throw FileSystemError.posix("Install download")
      }
    }
  }

  /// Deletes the partial file of a download that keeps nothing; a committed one is kept.
  func discard() throws {
    try? closeSink()
    guard !committed else { return }
    try folder.withAccess { _ in
      guard unlinkat(directory.rawValue, partialName, 0) == 0 || errno == ENOENT else {
        throw FileSystemError.posix("Remove partial file")
      }
    }
  }

  private func status(of entry: String) throws -> stat? {
    try folder.withAccess { _ -> stat? in
      var value = stat()
      if fstatat(directory.rawValue, entry, &value, AT_SYMLINK_NOFOLLOW) == 0 { return value }
      guard errno == ENOENT else { throw FileSystemError.posix("Inspect download destination") }
      return nil
    }
  }
}
