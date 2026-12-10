import Foundation
import Darwin
import NitroModules

/// Leaf symlinks are rejected; creation and removal pin the parent by descriptor.
enum FileSystemFileIO {
  static func requireRegular(_ value: stat) throws {
    switch value.st_mode & mode_t(S_IFMT) {
    case mode_t(S_IFREG): return
    case mode_t(S_IFDIR): throw FileSystemError(.isADirectory, "Expected a regular file")
    case mode_t(S_IFLNK): throw FileSystemError(.invalidPath, "File symlinks are not supported in this slice")
    default: throw FileSystemError(.ioError, "Only regular files are supported")
    }
  }

  /// Resolves aliases first so the bundle stays protected through them.
  static func requireWritable(_ descriptor: FileSystemDescriptor) throws {
    let resolved = try resolvedPath(of: descriptor)
    let bundle = Bundle.main.bundleURL.resolvingSymlinksInPath().path
    guard resolved != bundle, !resolved.hasPrefix(bundle + "/") else {
      throw FileSystemError(.permissionDenied, "The app bundle is read-only")
    }
  }

  static func resolvedPath(of descriptor: FileSystemDescriptor) throws -> String {
    var path = [CChar](repeating: 0, count: Int(MAXPATHLEN))
    guard fcntl(descriptor.rawValue, F_GETPATH, &path) != -1 else {
      throw FileSystemError.posix("Resolve descriptor path")
    }
    return String(cString: path)
  }

  /// A missing parent resolves through its deepest existing folder; only that folder is opened.
  static func pathWithResolvedParents(of url: URL) throws -> String {
    var folders = url.path.split(separator: "/").map(String.init)
    guard let name = folders.popLast() else { return "/" }
    var unresolved = [name]
    while true {
      let folder = Darwin.open("/" + folders.joined(separator: "/"), O_RDONLY | O_DIRECTORY | O_CLOEXEC)
      if folder >= 0 {
        defer { Darwin.close(folder) }
        let resolved = try resolvedPath(of: FileSystemDescriptor(rawValue: folder))
        return (resolved == "/" ? "" : resolved) + "/" + unresolved.reversed().joined(separator: "/")
      }
      guard errno == ENOENT, let missing = folders.popLast() else {
        throw FileSystemError.posix("Resolve parent folder")
      }
      unresolved.append(missing)
    }
  }

  /// `writing` also requires the parent to be outside the app bundle.
  static func withParent<T>(
    _ url: URL, intermediates: Bool = false, writing: Bool = false,
    _ operation: (FileSystemDescriptor, String) throws -> T
  ) throws -> T {
    let components = url.path.split(separator: "/").map(String.init)
    guard let name = components.last else {
      throw FileSystemError(.isADirectory, "The filesystem root is a directory")
    }
    var ancestor = url.deletingLastPathComponent()
    var missing: [String] = []
    var parent = Darwin.open(ancestor.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
    while parent < 0 && errno == ENOENT && intermediates {
      guard ancestor.path != "/" else { break }
      missing.append(ancestor.lastPathComponent)
      ancestor.deleteLastPathComponent()
      parent = Darwin.open(ancestor.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
    }
    guard parent >= 0 else { throw FileSystemError.posix("Open parent directory") }
    defer { Darwin.close(parent) }
    for component in missing.reversed() {
      try requireWritable(FileSystemDescriptor(rawValue: parent))
      if mkdirat(parent, component, mode_t(0o777)) != 0 && errno != EEXIST {
        throw FileSystemError.posix("Create parent directory")
      }
      let next = openat(parent, component, O_RDONLY | O_DIRECTORY | O_CLOEXEC)
      guard next >= 0 else { throw FileSystemError.posix("Open parent directory") }
      Darwin.close(parent)
      parent = next
    }
    let directory = FileSystemDescriptor(rawValue: parent)
    // Pin the actual parent, including system aliases such as /var -> /private/var.
    if writing { try requireWritable(directory) }
    return try operation(directory, name)
  }

  /// Nil when nothing exists; an entry of another kind throws.
  static func metadata(_ url: URL) throws -> stat? {
    do {
      let value = try FileSystemDirectIO.metadata(url)
      try requireRegular(value)
      return value
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return nil }
      throw failure
    }
  }

  /// `flags` holds the access mode and `O_APPEND`; safety flags are added. Caller owns the result.
  static func openRegular(
    in parent: FileSystemDescriptor, named name: String, flags: Int32,
    create: Bool = false, overwrite: Bool = true
  ) throws -> FileSystemDescriptor {
    var value = stat()
    if fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 {
      try requireRegular(value)
    } else if errno != ENOENT {
      throw FileSystemError.posix("Check file type")
    }
    let flags = flags | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK
    var descriptor: Int32
    if create {
      descriptor = openat(parent.rawValue, name, flags | O_CREAT | O_EXCL, mode_t(0o666))
      if descriptor < 0 && errno == EEXIST && overwrite {
        descriptor = openat(parent.rawValue, name, flags)
      }
    } else {
      descriptor = openat(parent.rawValue, name, flags)
    }
    guard descriptor >= 0 else { throw FileSystemError.posix("Open file") }
    do {
      guard fstat(descriptor, &value) == 0 else { throw FileSystemError.posix("Inspect open file") }
      try requireRegular(value)
    } catch {
      Darwin.close(descriptor)
      throw error
    }
    return FileSystemDescriptor(rawValue: descriptor)
  }

  static func withFile<T>(_ url: URL, _ operation: (FileSystemDescriptor) throws -> T) throws -> T {
    let descriptor = try FileSystemDirectIO.openFile(url, flags: O_RDONLY)
    return try closing(descriptor, after: operation)
  }

  /// A close failure is reported, since some filesystems surface write errors there.
  static func withFile<T>(
    _ url: URL, writing access: FileSystemWriteAccess, intermediates: Bool = false,
    _ operation: (FileSystemDescriptor) throws -> T
  ) throws -> T {
    // Exclusive creation needs O_CREAT | O_EXCL: never open the collision for reading first.
    if access != .createExclusive, try metadata(url) != nil {
      return try withExistingFile(url, writing: access, operation)
    }
    return try withParent(url, intermediates: intermediates, writing: true) { parent, name in
      let flags = O_WRONLY | (access == .append ? O_APPEND : 0)
      let descriptor = try openRegular(
        in: parent, named: name, flags: flags, create: true, overwrite: access != .createExclusive)
      return try closing(descriptor) { descriptor in
        try requireWritable(descriptor)
        // Never pass O_TRUNC to open: the actual descriptor must be regular first.
        if access == .truncate && ftruncate(descriptor.rawValue, 0) != 0 {
          throw FileSystemError.posix("Truncate file")
        }
        return try operation(descriptor)
      }
    }
  }

  /// A failure inside `operation` wins over any close error.
  static func closing<T>(
    _ descriptor: FileSystemDescriptor, after operation: (FileSystemDescriptor) throws -> T
  ) throws -> T {
    var closed = false
    defer { if !closed { try? descriptor.close() } }
    let result = try operation(descriptor)
    closed = true
    try descriptor.close()
    return result
  }

  /// Requires EOF right after `buffer`, so a file that changes length mid-read fails.
  private static func readExactly(
    from descriptor: FileSystemDescriptor, into buffer: UnsafeMutableRawBufferPointer
  ) throws {
    var offset = 0
    while offset < buffer.count {
      let count = Darwin.read(descriptor.rawValue, buffer.baseAddress!.advanced(by: offset), buffer.count - offset)
      if count < 0 {
        if errno == EINTR { continue }
        throw FileSystemError.posix("Read file")
      }
      guard count > 0 else { throw FileSystemError(.ioError, "File shrank while reading") }
      offset += count
    }
    var probe: UInt8 = 0
    while true {
      let count = Darwin.read(descriptor.rawValue, &probe, 1)
      if count < 0 && errno == EINTR { continue }
      if count < 0 { throw FileSystemError.posix("Read file") }
      guard count == 0 else { throw FileSystemError(.ioError, "File grew while reading") }
      return
    }
  }

  static func length(of descriptor: FileSystemDescriptor) throws -> Int {
    var value = stat()
    guard fstat(descriptor.rawValue, &value) == 0 else { throw FileSystemError.posix("Read file size") }
    return Int(value.st_size)
  }

  /// Reads until EOF, so it tolerates a file whose length changes mid-read.
  static func forEachChunk(
    _ url: URL, beforeRead: () throws -> Void = {}, onOpen: ((Int) -> Void)? = nil,
    _ body: (UnsafeRawBufferPointer) throws -> Void
  ) throws {
    try withFile(url) { descriptor in
      if let onOpen { try onOpen(length(of: descriptor)) }
      let buffer = UnsafeMutableRawBufferPointer.allocate(byteCount: 64 * 1024, alignment: 16)
      defer { buffer.deallocate() }
      while true {
        let count = try readChunk(descriptor, into: buffer, beforeRead: beforeRead)
        if count == 0 { return }
        try body(UnsafeRawBufferPointer(rebasing: buffer[..<count]))
      }
    }
  }

  private static func readChunk(_ descriptor: FileSystemDescriptor, into buffer: UnsafeMutableRawBufferPointer, beforeRead: () throws -> Void) throws -> Int {
    var count: Int
    repeat {
      try beforeRead()
      count = Darwin.read(descriptor.rawValue, buffer.baseAddress, buffer.count)
    } while count < 0 && errno == EINTR
    guard count >= 0 else { throw FileSystemError.posix("Read file") }
    return count
  }

  static func data(_ url: URL) throws -> Data {
    try withFile(url) { descriptor in
      let length = try length(of: descriptor)
      var data = Data(count: length)
      try data.withUnsafeMutableBytes { bytes in
        guard bytes.count > 0 else { return }
        try readExactly(from: descriptor, into: bytes)
      }
      return data
    }
  }

  /// Native-owned, so safe to resolve off the JS thread. Not zero-copy: the kernel copies in once.
  static func arrayBuffer(_ url: URL) throws -> ArrayBuffer {
    try withFile(url) { descriptor in
      let length = try length(of: descriptor)
      let buffer = ArrayBuffer.allocate(size: length)
      if length > 0 {
        try readExactly(from: descriptor, into: UnsafeMutableRawBufferPointer(start: buffer.data, count: length))
      }
      return buffer
    }
  }

  /// Strict: invalid UTF-8 fails `ioError` rather than being replaced.
  static func text(_ url: URL) throws -> String {
    let contents = try data(url)
    guard let text = String(data: contents, encoding: .utf8) else {
      throw FileSystemError(.ioError, "File contents are not valid UTF-8")
    }
    return text
  }

  static func writeText(_ text: String, to url: URL, append: Bool) throws {
    try write(Data(text.utf8), to: url, append: append)
  }

  /// The caller must own `contents`: copy buffers borrowed from JS before the I/O queue.
  static func write(_ contents: Data, to url: URL, append: Bool) throws {
    try withFile(url, writing: append ? .append : .truncate) { descriptor in
      try contents.withUnsafeBytes { bytes in
        guard let base = bytes.baseAddress else { return }
        var offset = 0
        while offset < bytes.count {
          let count = Darwin.write(descriptor.rawValue, base.advanced(by: offset), bytes.count - offset)
          if count < 0 {
            if errno == EINTR { continue }
            throw FileSystemError.posix("Write file")
          }
          guard count > 0 else { throw FileSystemError(.ioError, "Write made no progress") }
          offset += count
        }
      }
    }
  }

  static func remove(_ url: URL, idempotent: Bool) throws {
    do {
      try withParent(url, writing: true) { parent, name in
        var value = stat()
        guard fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
          throw FileSystemError.posix("Inspect file before removal")
        }
        try requireRegular(value)
        // No AT_REMOVEDIR: a concurrent swap to a directory cannot delete it.
        guard unlinkat(parent.rawValue, name, 0) == 0 else { throw FileSystemError.posix("Remove file") }
      }
    } catch {
      let failure = FileSystemError.convert(error)
      if idempotent && failure.code == .notFound { return }
      throw failure
    }
  }
}
