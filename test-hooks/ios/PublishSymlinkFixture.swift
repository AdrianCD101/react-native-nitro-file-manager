import Darwin
import Foundation

/// An owned symlink lets Harness test folder escape without exposing a general link API.
enum PublishSymlinkFixture {
  private static let folder = "harness-publish-symlink"
  private static var link: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent(folder)
  }
  private static var target: URL {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent(folder)
  }

  static func prepare() throws -> String {
    guard mkdir(target.path, mode_t(0o700)) == 0 else {
      throw FileSystemError.posix("Create Publish symlink fixture target")
    }
    guard symlink(target.path, link.path) == 0 else {
      let failure = FileSystemError.posix("Create Publish folder symlink")
      _ = rmdir(target.path)
      throw failure
    }
    return folder
  }

  static func remove() throws {
    var metadata = stat()
    guard lstat(link.path, &metadata) == 0 else {
      if errno == ENOENT { return }
      throw FileSystemError.posix("Inspect Publish symlink fixture")
    }
    guard metadata.st_mode & mode_t(S_IFMT) == mode_t(S_IFLNK),
      try FileManager.default.destinationOfSymbolicLink(atPath: link.path) == target.path else {
      throw FileSystemError(.invalidPath, "Publish fixture no longer owns this symlink")
    }
    // Never recursively delete the target: unexpected output must be visible to the test.
    guard rmdir(target.path) == 0 else { throw FileSystemError.posix("Remove Publish fixture target") }
    guard unlink(link.path) == 0 else { throw FileSystemError.posix("Remove Publish fixture symlink") }
  }
}
