import Foundation
import Darwin

/// Descriptor-based directory operations. Leaf symlinks are rejected; the root directory is not supported.
enum FileSystemDirectoryIO {
  /// Require `value` to describe a directory; symlinks and other kinds fail
  /// with the matching `FileSystemErrorCode`.
  static func requireDirectory(_ value: stat) throws {
    switch value.st_mode & mode_t(S_IFMT) {
    case mode_t(S_IFDIR): return
    case mode_t(S_IFLNK): throw FileSystemError(.invalidPath, "Directory symlinks are not supported in this slice")
    default: throw FileSystemError(.notADirectory, "Expected a directory")
    }
  }

  /// The `stat` record of the directory at `url`, or nil when nothing exists
  /// there. An entry of another kind throws instead of returning nil.
  static func metadata(_ url: URL) throws -> stat? {
    do {
      guard url.path != "/" else { throw FileSystemError(.isADirectory, "The filesystem root is not supported") }
      let value = try FileSystemDirectIO.metadata(url)
      try requireDirectory(value)
      return value
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return nil }
      throw failure
    }
  }

  /// Create the directory at `url`, and its missing ancestors when
  /// `intermediates` is set. An existing directory fails with `alreadyExists`;
  /// an existing file with `notADirectory`.
  static func create(_ url: URL, intermediates: Bool) throws {
    try FileSystemFileIO.withParent(url, intermediates: intermediates, writing: true) { parent, name in
      var value = stat()
      if fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 {
        if value.fileSystemIsDirectory {
          throw FileSystemError(.alreadyExists, "Directory already exists")
        }
        try requireDirectory(value)
      } else if errno != ENOENT {
        throw FileSystemError.posix("Check directory type")
      }
      guard mkdirat(parent.rawValue, name, mode_t(0o777)) == 0 else {
        throw FileSystemError.posix("Create directory")
      }
    }
  }

  /// Immediate children that are regular files or directories; other entry kinds are skipped.
  static func list(_ url: URL, afterEntry: () throws -> Void = {}) throws -> [FileSystemDirectoryChild] {
    try FileSystemDirectoryEnumeration.mapChildren(of: url, afterEntry: afterEntry) { name, metadata in
      FileSystemDirectoryChild(name: name, isDirectory: metadata.fileSystemIsDirectory)
    }
  }

  /// Remove the directory at `url` and everything inside it. A missing
  /// directory is ignored when `idempotent` is set and fails with `notFound`
  /// otherwise.
  static func remove(_ url: URL, idempotent: Bool, afterFirstChildRemoved: (() -> Void)? = nil) throws {
    do {
      try FileSystemFileIO.withParent(url, writing: true) { parent, name in
        var value = stat()
        guard fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
          throw FileSystemError.posix("Inspect directory before removal")
        }
        try requireDirectory(value)
        try removeTree(in: parent, named: name, afterFirstChildRemoved: afterFirstChildRemoved)
      }
    } catch {
      let failure = FileSystemError.convert(error)
      if idempotent && failure.code == .notFound { return }
      throw failure
    }
  }

  /// Open the directory `name` under an already open `parent`. Symlinks are
  /// not followed. The caller owns the descriptor.
  static func openDirectory(in parent: FileSystemDescriptor, named name: String) throws -> FileSystemDescriptor {
    let descriptor = openat(parent.rawValue, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
    guard descriptor >= 0 else { throw FileSystemError.posix("Open directory") }
    return FileSystemDescriptor(rawValue: descriptor)
  }

  /// The names of every entry directly inside `directory`, excluding `.` and
  /// `..`. The descriptor stays open and its offset is untouched.
  static func childNames(of directory: FileSystemDescriptor) throws -> [String] {
    // fdopendir takes ownership of its descriptor, so enumerate through a duplicate.
    let duplicate = dup(directory.rawValue)
    guard duplicate >= 0 else { throw FileSystemError.posix("Duplicate directory descriptor") }
    guard let stream = fdopendir(duplicate) else {
      Darwin.close(duplicate)
      throw FileSystemError.posix("Open directory stream")
    }
    defer { closedir(stream) }
    rewinddir(stream)
    var names: [String] = []
    while true {
      errno = 0
      guard let entry = readdir(stream) else {
        if errno != 0 { throw FileSystemError.posix("Read directory") }
        return names
      }
      let name = withUnsafePointer(to: &entry.pointee.d_name) { pointer in
        pointer.withMemoryRebound(to: CChar.self, capacity: MemoryLayout.size(ofValue: pointer.pointee)) {
          String(cString: $0)
        }
      }
      if name == "." || name == ".." { continue }
      names.append(name)
    }
  }

  /// Remove the directory `name` under `parent` together with its whole
  /// subtree. Children that vanish mid-walk are ignored.
  static func removeTree(in parent: FileSystemDescriptor, named name: String,
    afterFirstChildRemoved: (() -> Void)? = nil
  ) throws {
    let directory = try openDirectory(in: parent, named: name)
    defer { try? directory.close() }
    // Resolve the actual target so the app bundle stays protected through aliases.
    try FileSystemFileIO.requireWritable(directory)
    var onFirstRemoval = afterFirstChildRemoved
    for child in try childNames(of: directory) {
      var value = stat()
      guard fstatat(directory.rawValue, child, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
        if errno == ENOENT { continue }
        throw FileSystemError.posix("Inspect child before removal")
      }
      if value.fileSystemIsDirectory {
        try removeTree(in: directory, named: child)
      } else if unlinkat(directory.rawValue, child, 0) != 0 {
        if errno == ENOENT { continue }
        throw FileSystemError.posix("Remove child")
      }
      onFirstRemoval?()
      onFirstRemoval = nil
    }
    guard unlinkat(parent.rawValue, name, AT_REMOVEDIR) == 0 else {
      throw FileSystemError.posix("Remove directory")
    }
  }
}
