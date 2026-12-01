import Darwin

/// Owns the destination only after creation, retaining its parent through commit and cleanup.
final class CopyCleanup {
  private var parent: FileSystemDescriptor?
  private var name = ""
  private var isDirectory = false
  private var created = false
  private let failCleanup = CopyCleanupFaultSeam.shared.take()

  deinit { try? parent?.close() }

  func pin(parent: FileSystemDescriptor, name: String, isDirectory: Bool) throws {
    let descriptor = dup(parent.rawValue)
    guard descriptor >= 0 else { throw FileSystemError.posix("Pin copy destination") }
    self.parent = FileSystemDescriptor(rawValue: descriptor)
    self.name = name
    self.isDirectory = isDirectory
  }

  func didCreate() { created = true }

  /// A move's copy belongs to the caller once the move commits, even if removing its source fails.
  func disarm() { created = false }

  func removingCopy(after error: Error) -> Error {
    guard created, let parent else { return error }
    do {
      if failCleanup { throw FileSystemError(.permissionDenied, "Injected copy cleanup failure") }
      if isDirectory {
        try FileSystemDirectoryIO.removeTree(in: parent, named: name)
      } else if unlinkat(parent.rawValue, name, 0) != 0 && errno != ENOENT {
        throw FileSystemError.posix("Remove copy")
      }
      return error
    } catch let cleanup {
      return FileSystemError.convert(error).appendingCleanupFailure(cleanup, label: "copy cleanup failed")
    }
  }
}
