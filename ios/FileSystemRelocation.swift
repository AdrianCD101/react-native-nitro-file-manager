import Darwin
import Foundation
import NitroModules

/// Destination resolution, hazard checks, and moves for copy, move, and rename.
/// Copy I/O lives in `FileSystemCopyIO`.
enum FileSystemRelocation {
  /// Snapshot the destination object's URL and kind on the calling thread.
  /// Returns nil for objects this library did not create.
  static func target(of entry: any HybridFileSystemEntrySpec) -> FileSystemEntryTarget? {
    if let directory = entry as? HybridDirectory { return FileSystemEntryTarget(snapshot: directory.snapshot, isDirectory: true) }
    if let file = entry as? HybridFile { return FileSystemEntryTarget(snapshot: file.snapshot, isDirectory: false) }
    return nil
  }

  /// An existing destination directory receives a child named after the source.
  /// A missing Directory object is the exact destination for a directory source and
  /// `notFound` for a file source. A File object is exact for a file source and
  /// `isADirectory` for a directory source, regardless of what is on disk.
  static func resolve(source: URL, sourceIsDirectory: Bool, target: FileSystemEntryTarget?) throws -> FileSystemAccessSnapshot {
    guard let target else {
      throw FileSystemError(.invalidArgument, "Destination must be a File or Directory from this library")
    }
    guard target.isDirectory else {
      guard !sourceIsDirectory else {
        throw FileSystemError(.isADirectory, "A directory cannot be relocated to a file destination")
      }
      return target.snapshot
    }
    let exists = try target.snapshot.withAccess { try FileSystemDirectoryIO.metadata($0) } != nil
    if exists {
      return target.snapshot.at(try target.url.fileSystemChild(source.lastPathComponent, isDirectory: sourceIsDirectory))
    }
    guard sourceIsDirectory else {
      throw FileSystemError(.notFound, "Destination directory does not exist")
    }
    return target.snapshot
  }

  /// Reject a destination that is the source, lies inside it, or contains it, before anything is
  /// written or removed. A destination holding the source would be replaced with the source still
  /// inside it. Both sides' parent folders are resolved through symlinks first, so an alias such as
  /// /var -> /private/var cannot hide the source (ADR 0023). Leaf names compare as written, and
  /// the resolved paths serve only this comparison.
  static func checkHazards(source: URL, destination: URL, sourceIsDirectory: Bool) throws {
    // As given first: resolving respells parents in the volume's own letter case and Unicode
    // form, which can hide a match the given paths show.
    try checkHazards(sourcePath: source.path, destinationPath: destination.path, sourceIsDirectory: sourceIsDirectory)
    try checkHazards(
      sourcePath: resolvedSourcePath(source, isDirectory: sourceIsDirectory),
      destinationPath: FileSystemFileIO.pathWithResolvedParents(of: destination),
      sourceIsDirectory: sourceIsDirectory)
  }

  /// The source's path with its parent folders resolved. A copy opens the source itself, never
  /// its parent, and a picked file's or folder's parent lies outside its grant. So when the
  /// parent refuses, the source is opened instead, as the copy does next, and its last component
  /// is kept as written. Falling back to the written path would let `/var` miss
  /// `/private/var` again.
  private static func resolvedSourcePath(_ source: URL, isDirectory: Bool) throws -> String {
    do {
      return try FileSystemFileIO.pathWithResolvedParents(of: source)
    } catch let error as FileSystemError where error.code == .permissionDenied {
      let entry = isDirectory
        ? try FileSystemDirectIO.openDirectory(source)
        : try FileSystemDirectIO.openFile(source, flags: O_RDONLY)
      defer { try? entry.close() }
      let resolved = try FileSystemFileIO.resolvedPath(of: entry)
      let parent = resolved[..<(resolved.lastIndex(of: "/") ?? resolved.startIndex)]
      return parent + "/" + source.lastPathComponent
    }
  }

  /// The comparison behind `checkHazards(source:destination:sourceIsDirectory:)`, on paths as
  /// given. `rename` uses it directly: it stays in one folder, so resolving that shared parent
  /// could not change the outcome.
  private static func checkHazards(sourcePath from: String, destinationPath to: String, sourceIsDirectory: Bool) throws {
    if from == to {
      throw FileSystemError(.invalidArgument, "Source and destination are the same entry")
    }
    if sourceIsDirectory && to.hasPrefix(from + "/") {
      throw FileSystemError(.invalidArgument, "Destination is inside the source directory")
    }
    if from.hasPrefix(to + "/") {
      throw FileSystemError(.invalidArgument, "Destination contains the source")
    }
  }

  /// Inspect what already occupies the destination name, changing nothing. Kind mismatches
  /// always reject; a same-kind entry rejects unless `overwrite`.
  /// - Returns: Whether an existing directory occupies the name and must be replaced.
  static func inspectDestination(
    in parent: FileSystemDescriptor, named name: String, isDirectory: Bool, overwrite: Bool
  ) throws -> Bool {
    var value = stat()
    guard fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
      if errno == ENOENT { return false }
      throw FileSystemError.posix("Inspect destination")
    }
    if value.fileSystemIsDirectory {
      guard isDirectory else { throw FileSystemError(.isADirectory, "Destination is a directory") }
      guard overwrite else { throw FileSystemError(.alreadyExists, "Destination directory already exists") }
      return true
    }
    guard !isDirectory else { throw FileSystemError(.notADirectory, "Destination is a file") }
    guard overwrite else { throw FileSystemError(.alreadyExists, "Destination file already exists") }
    return false
  }

  /// Applies `inspectDestination`, then removes an existing directory tree. An existing file is
  /// left for the caller to replace.
  static func prepareDestination(
    in parent: FileSystemDescriptor, named name: String, isDirectory: Bool, overwrite: Bool
  ) throws {
    if try inspectDestination(in: parent, named: name, isDirectory: isDirectory, overwrite: overwrite) {
      try FileSystemDirectoryIO.removeTree(in: parent, named: name)
    }
  }

  /// The source's metadata, checked to be the kind the moving object represents.
  static func inspectSource(in parent: FileSystemDescriptor, named name: String, isDirectory: Bool) throws -> stat {
    var value = stat()
    guard fstatat(parent.rawValue, name, &value, AT_SYMLINK_NOFOLLOW) == 0 else {
      throw FileSystemError.posix("Inspect source")
    }
    if isDirectory {
      try FileSystemDirectoryIO.requireDirectory(value)
    } else {
      try FileSystemFileIO.requireRegular(value)
    }
    return value
  }

  /// Copy a file or directory tree after the hazard checks pass. `overwrite`
  /// replaces a same-kind destination; kind mismatches always reject.
  /// A folder copy reporting progress first walks the source for its total; the walk stops
  /// between entries like the copy does.
  static func copy(_ source: URL, to destination: URL, isDirectory: Bool, overwrite: Bool, steps: RequestSteps, cleanup: CopyCleanup) throws {
    try checkHazards(source: source, destination: destination, sourceIsDirectory: isDirectory)
    if isDirectory {
      try steps.measureTree { Int(try FileSystemDirectorySize.size(of: source, afterEntry: steps.beforeStep)) }
    }
    if overwrite {
      try CopyReplacement.copy(source, to: destination, isDirectory: isDirectory, steps: steps, cleanup: cleanup)
    } else if isDirectory {
      try FileSystemCopyIO.copyTree(source, to: destination, overwrite: false, steps: steps, cleanup: cleanup)
    } else {
      try FileSystemCopyIO.copyFile(source, to: destination, overwrite: overwrite, steps: steps, cleanup: cleanup)
    }
  }

  /// Rename within one volume. Across volumes, copy as `copy` does, with its stop, cleanup,
  /// overwrite swap and progress, then commit and remove the source, which cannot be stopped.
  /// Replacing a file by rename is atomic; replacing a directory tree is not.
  static func move(_ source: URL, to destination: URL, isDirectory: Bool, overwrite: Bool,
    steps: RequestSteps, cleanup: CopyCleanup
  ) throws -> FileSystemMoveIdentity {
    try checkHazards(source: source, destination: destination, sourceIsDirectory: isDirectory)
    if try MoveWithinVolume.rename(source, to: destination, isDirectory: isDirectory, overwrite: overwrite, steps: steps) {
      return .preserved
    }
    try copy(source, to: destination, isDirectory: isDirectory, overwrite: overwrite, steps: steps, cleanup: cleanup)
    try steps.commit()
    cleanup.disarm()
    if isDirectory {
      try FileSystemDirectoryIO.remove(source, idempotent: false) {
        FirstStepHoldSeam.move(at: .duringSourceRemoval).pauseIfArmed()
      }
    } else {
      try FileSystemFileIO.remove(source, idempotent: false)
    }
    return .replaced
  }

  /// Rename `source` to `destination` in the same folder. Never overwrites.
  static func rename(_ source: URL, to destination: URL, isDirectory: Bool) throws {
    try checkHazards(sourcePath: source.path, destinationPath: destination.path, sourceIsDirectory: isDirectory)
    try FileSystemFileIO.withParent(source, writing: true) { sourceParent, sourceName in
      _ = try inspectSource(in: sourceParent, named: sourceName, isDirectory: isDirectory)
      try FileSystemFileIO.withParent(destination, writing: true) { destinationParent, destinationName in
        _ = try inspectDestination(
          in: destinationParent, named: destinationName, isDirectory: isDirectory, overwrite: false)
        guard renameat(sourceParent.rawValue, sourceName, destinationParent.rawValue, destinationName) == 0 else {
          throw FileSystemError.posix("Rename entry")
        }
      }
    }
  }

  /// The URL `rename` moves `source` to: `newName`, validated as a single path
  /// component, beside the source. Touches nothing on disk.
  static func renameDestination(for source: URL, newName: String, isDirectory: Bool) throws -> URL {
    try FileSystemEntryName.validate(newName)
    return try source.deletingLastPathComponent().fileSystemChild(newName, isDirectory: isDirectory)
  }
}
