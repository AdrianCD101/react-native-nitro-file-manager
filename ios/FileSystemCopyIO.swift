import Darwin
import Foundation

/// Descriptor-based copies. Only regular files and directories are copied;
/// other entry kinds inside a tree are skipped, matching `Directory.list`.
enum FileSystemCopyIO {
  /// Copy the regular file at `source` to `destination`. An existing
  /// destination is replaced when `overwrite` is set and fails with
  /// `alreadyExists` otherwise.
  static func copyFile(_ source: URL, to destination: URL, overwrite: Bool,
    steps: RequestSteps? = nil, cleanup: CopyCleanup? = nil
  ) throws {
    try steps?.beforeStep()
    try FileSystemFileIO.withFile(source) { from in
      try steps?.onOpen?(FileSystemFileIO.length(of: from))
      try FileSystemFileIO.withParent(destination, writing: true) { parent, name in
        let existed = try FileSystemFileIO.metadata(destination) != nil
        try cleanup?.pin(parent: parent, name: name, isDirectory: false)
        let to = try FileSystemFileIO.openRegular(in: parent, named: name, flags: O_WRONLY,
          create: true, overwrite: overwrite)
        if !existed { cleanup?.didCreate() }
        try FileSystemFileIO.closing(to) { output in
          if overwrite && ftruncate(output.rawValue, 0) != 0 { throw FileSystemError.posix("Truncate file") }
          try copyContents(from: from, to: output,
            checkActive: { try steps?.beforeStep() }, didWriteChunk: { try steps?.afterChunk(bytes: $0) })
        }
      }
    }
  }

  /// Copy the directory at `source` and its subtree to `destination`, which
  /// must not exist unless `overwrite` is set, in which case an existing
  /// directory tree there is removed first.
  static func copyTree(_ source: URL, to destination: URL, overwrite: Bool,
    steps: RequestSteps? = nil, cleanup: CopyCleanup? = nil
  ) throws {
    try steps?.beforeStep()
    let from = try FileSystemDirectIO.openDirectory(source)
    defer { try? from.close() }
    try FileSystemFileIO.withParent(destination, writing: true) { destinationParent, destinationName in
      try cleanup?.pin(parent: destinationParent, name: destinationName, isDirectory: true)
      try FileSystemRelocation.prepareDestination(
        in: destinationParent, named: destinationName, isDirectory: true, overwrite: overwrite)
      guard mkdirat(destinationParent.rawValue, destinationName, mode_t(0o777)) == 0 else {
        throw FileSystemError.posix("Create destination directory")
      }
      cleanup?.didCreate()
      let to = try FileSystemDirectoryIO.openDirectory(in: destinationParent, named: destinationName)
      defer { try? to.close() }
      try copyChildren(from: from, to: to, steps: steps)
    }
  }

  /// Recursively copy every regular file and directory inside the open
  /// directory `from` into the open, empty directory `to`.
  private static func copyChildren(from: FileSystemDescriptor, to: FileSystemDescriptor, steps: RequestSteps?) throws {
    for child in try FileSystemDirectoryIO.childNames(of: from) {
      try steps?.beforeStep()
      try copyChild(child, from: from, to: to, steps: steps)
    }
  }

  private static func copyChild(_ child: String, from: FileSystemDescriptor, to: FileSystemDescriptor,
    steps: RequestSteps?
  ) throws {
    var value = stat()
    guard fstatat(from.rawValue, child, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
      if errno == ENOENT { return }
      throw FileSystemError.posix("Inspect child before copy")
    }
    if value.fileSystemIsDirectory {
      try copyChildDirectory(child, from: from, to: to, steps: steps)
    } else if value.fileSystemIsRegular {
      try copyChildFile(child, from: from, to: to, steps: steps)
    }
  }

  private static func copyChildDirectory(_ child: String, from: FileSystemDescriptor, to: FileSystemDescriptor,
    steps: RequestSteps?
  ) throws {
    guard mkdirat(to.rawValue, child, mode_t(0o777)) == 0 else {
      throw FileSystemError.posix("Create directory")
    }
    let nestedFrom = try FileSystemDirectoryIO.openDirectory(in: from, named: child)
    defer { try? nestedFrom.close() }
    let nestedTo = try FileSystemDirectoryIO.openDirectory(in: to, named: child)
    defer { try? nestedTo.close() }
    try copyChildren(from: nestedFrom, to: nestedTo, steps: steps)
  }

  private static func copyChildFile(_ child: String, from: FileSystemDescriptor, to: FileSystemDescriptor,
    steps: RequestSteps?
  ) throws {
    let source = try FileSystemFileIO.openRegular(in: from, named: child, flags: O_RDONLY)
    try FileSystemFileIO.closing(source) { input in
      let target = try FileSystemFileIO.openRegular(in: to, named: child, flags: O_WRONLY,
        create: true, overwrite: false)
      try FileSystemFileIO.closing(target) { output in
        try copyContents(from: input, to: output,
          checkActive: { try steps?.beforeStep() }, didWriteChunk: { try steps?.afterChunk(bytes: $0) })
      }
    }
  }

  /// Streams bytes in 64 KiB chunks, checking activity before reads and writes.
  /// Calls `didWriteChunk` with the chunk's byte count after each complete chunk, allowing a
  /// worker to report progress and park.
  static func copyContents(from: FileSystemDescriptor, to: FileSystemDescriptor,
    checkActive: () throws -> Void = {}, didWriteChunk: (Int) throws -> Void = { _ in }
  ) throws {
    let buffer = UnsafeMutableRawBufferPointer.allocate(byteCount: 64 * 1024, alignment: 16)
    defer { buffer.deallocate() }
    while true {
      try checkActive()
      let count = try readChunk(from: from, into: buffer)
      if count == 0 { return }
      try writeChunk(to: to, from: buffer, count: count, checkActive: checkActive)
      try didWriteChunk(count)
    }
  }

  /// Reads one chunk, retrying interrupted system calls without losing bytes.
  private static func readChunk(from: FileSystemDescriptor, into buffer: UnsafeMutableRawBufferPointer) throws -> Int {
    while true {
      let count = Darwin.read(from.rawValue, buffer.baseAddress, buffer.count)
      if count < 0 && errno == EINTR { continue }
      guard count >= 0 else { throw FileSystemError.posix("Read file") }
      return count
    }
  }

  /// Writes a complete chunk, handling partial writes and checking cancellation between them.
  private static func writeChunk(to: FileSystemDescriptor, from buffer: UnsafeMutableRawBufferPointer,
    count: Int, checkActive: () throws -> Void
  ) throws {
    var offset = 0
    while offset < count {
      try checkActive()
      let written = Darwin.write(to.rawValue, buffer.baseAddress!.advanced(by: offset), count - offset)
      if written < 0 && errno == EINTR { continue }
      guard written >= 0 else { throw FileSystemError.posix("Write file") }
      guard written > 0 else { throw FileSystemError(.ioError, "Write made no progress") }
      offset += written
    }
  }
}
