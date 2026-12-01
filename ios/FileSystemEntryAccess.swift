import Darwin
import Foundation

enum FileSystemEntryAccess {
  /// Unlike fileExists, lstat/open distinguish missing sources from denied access.
  /// Opening read-only verifies current use; it makes no promise of write access.
  static func verify(_ url: URL, isDirectory: Bool) throws {
    let descriptor: FileSystemDescriptor
    if isDirectory { descriptor = try FileSystemDirectIO.openDirectory(url) }
    else { descriptor = try FileSystemDirectIO.openFile(url, flags: O_RDONLY) }
    try descriptor.close()
  }

  static func verify(_ snapshot: FileSystemAccessSnapshot, isDirectory: Bool) throws {
    try PickerCoordinatedRead.perform(snapshot) { try verify($0, isDirectory: isDirectory) }
  }

  static func makeEntry(_ snapshot: FileSystemAccessSnapshot, isDirectory: Bool) -> any HybridFileSystemEntrySpec {
    if isDirectory { return HybridDirectory(snapshot: snapshot) }
    return HybridFile(snapshot: snapshot)
  }
}
