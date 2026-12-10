import Darwin
import Foundation

/// The folder descriptor stays open until the download settles; one rename swaps the partial in
/// (ADR-0018). Names reach the filesystem as given, keeping Unicode form. Delegate queue only.
final class DownloadPartialFile {
  static let partialPrefix = ".nfm-download-"

  let folder: FileSystemAccessSnapshot
  let name: String
  let partialName: String
  private let directory: FileSystemDescriptor
  private var sink: FileSystemDescriptor?
  /// Past the point of no return: a later failure keeps the partial file, maybe the only copy.
  private(set) var committed = false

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

  static func checkDestination(_ destination: FileSystemAccessSnapshot, overwrite: Bool) throws {
    let folder = destination.at(destination.url.deletingLastPathComponent())
    try DownloadPartialFile(folder: folder, name: destination.url.lastPathComponent, partialName: newPartialName())
      .checkDestination(overwrite: overwrite)
  }

  /// Nothing happens when the partial file or its folder is gone.
  static func discard(_ data: DownloadResumeData) throws {
    try data.folderSnapshot().withAccess { folder in
      let partial = try folder.fileSystemChild(data.partialName, isDirectory: false)
      guard Darwin.unlink(partial.path) == 0 || errno == ENOENT else {
        throw FileSystemError.posix("Remove partial file")
      }
    }
  }

  static func newPartialName() -> String { partialPrefix + UUID().uuidString }

  func destination() throws -> FileSystemAccessSnapshot {
    folder.at(try folder.url.fileSystemChild(name, isDirectory: false))
  }

  func checkDestination(overwrite: Bool) throws {
    guard let value = try status(of: name) else { return }
    if value.st_mode & S_IFMT == S_IFDIR {
      throw FileSystemError(.isADirectory, "A folder occupies the download destination")
    }
    if !overwrite { throw FileSystemError(.alreadyExists, "The download destination already exists") }
  }

  func partialLength() throws -> Int64? {
    try status(of: partialName).map { Int64($0.st_size) }
  }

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

  /// `close` is where some filesystems report a failed write.
  func closeSink() throws {
    let current = sink
    sink = nil
    try current?.close()
  }

  /// `operation` commits first: the rename is the point of no return.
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
