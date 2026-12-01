import Darwin
import Foundation

/// Copies beside the destination, keeping the old entry untouched until commit.
enum CopyReplacement {
  /// Validates kinds, stages exclusively, then replaces the destination after closing the copy.
  static func copy(_ source: URL, to destination: URL, isDirectory: Bool,
    steps: RequestSteps, cleanup: CopyCleanup
  ) throws {
    try steps.beforeStep()
    if isDirectory {
      _ = try FileSystemDirectoryIO.metadata(source)
      _ = try FileSystemDirectoryIO.metadata(destination)
    } else {
      _ = try FileSystemFileIO.metadata(source)
      _ = try FileSystemFileIO.metadata(destination)
    }
    let stagedName = ".nfm-copy-\(UUID().uuidString)"
    let staged = destination.deletingLastPathComponent().appendingPathComponent(stagedName)
    try FileSystemFileIO.withParent(destination, writing: true) { parent, name in
      if isDirectory {
        try FileSystemCopyIO.copyTree(source, to: staged, overwrite: false, steps: steps, cleanup: cleanup)
      } else {
        try FileSystemCopyIO.copyFile(source, to: staged, overwrite: false, steps: steps, cleanup: cleanup)
      }
      try steps.commit()
      try replace(in: parent, staged: stagedName, destination: name, isDirectory: isDirectory)
    }
  }

  /// Swaps trees when supported, otherwise moves the old tree aside before replacement.
  private static func replace(in parent: FileSystemDescriptor, staged: String,
    destination: String, isDirectory: Bool
  ) throws {
    if isDirectory {
      if CopySwapFaultSeam.shared.swap(in: parent, staged: staged, destination: destination) == 0 {
        try? FileSystemDirectoryIO.removeTree(in: parent, named: staged)
        return
      }
      if errno != ENOENT {
        try replaceTree(in: parent, staged: staged, destination: destination)
        return
      }
    }
    try install(in: parent, staged: staged, destination: destination)
  }

  /// Installs a complete staged tree or file at its final name.
  private static func install(in parent: FileSystemDescriptor, staged: String,
    destination: String
  ) throws {
    guard renameat(parent.rawValue, staged, parent.rawValue, destination) == 0 else {
      throw FileSystemError.posix("Replace copy")
    }
  }

  /// Restores the old tree if installation fails; removal after success is best effort.
  private static func replaceTree(in parent: FileSystemDescriptor, staged: String,
    destination: String
  ) throws {
    let old = ".nfm-copy-old-\(UUID().uuidString)"
    if renameat(parent.rawValue, destination, parent.rawValue, old) != 0 {
      guard errno == ENOENT else { throw FileSystemError.posix("Move old copy aside") }
      try install(in: parent, staged: staged, destination: destination)
      return
    }
    do {
      try install(in: parent, staged: staged, destination: destination)
    } catch {
      guard renameat(parent.rawValue, old, parent.rawValue, destination) == 0 else {
        throw FileSystemError.convert(error).appendingCleanupFailure(
          FileSystemError.posix("Restore old copy"), label: "copy rollback failed")
      }
      throw error
    }
    try? FileSystemDirectoryIO.removeTree(in: parent, named: old)
  }
}
