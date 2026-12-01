import Darwin
import Foundation

/// Test-only links and folder modes inside Caches, so Harness can reach a folder through an alias
/// or through a parent that cannot be opened, without a general link or permission API.
/// Removing the folder that holds a link unlinks it without following it.
enum CacheFixture {
  /// Creates a symlink at `linkURI` whose target is the path of `targetURI`.
  /// - Throws: `invalidArgument` when either URI is outside Caches, or the `symlink(2)` failure.
  static func create(at linkURI: String, to targetURI: String) throws {
    let link = try cachePath(of: linkURI)
    let target = try cachePath(of: targetURI)
    guard symlink(target, link) == 0 else { throw FileSystemError.posix("Create cache symlink") }
  }

  /// Makes the folder at `folderURI` search-only (0o100) or readable again (0o700).
  /// - Throws: `invalidArgument` when the URI is outside Caches, or the `chmod(2)` failure.
  static func setReadable(_ readable: Bool, folderURI: String) throws {
    let folder = try cachePath(of: folderURI)
    guard chmod(folder, readable ? 0o700 : 0o100) == 0 else { throw FileSystemError.posix("Change cache folder mode") }
  }

  /// The decoded path of a `file://` URI that lies inside Caches.
  private static func cachePath(of uri: String) throws -> String {
    let path = try URL.makeFileSystemURL(uri).path
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].path
    guard path.hasPrefix(caches + "/") else {
      throw FileSystemError(.invalidArgument, "Test fixtures must stay inside the cache directory")
    }
    return path
  }
}
