import Darwin
import Foundation

/// Lets Harness reach a folder through an alias or an unopenable parent, without a general API.
enum CacheFixture {
  static func create(at linkURI: String, to targetURI: String) throws {
    let link = try cachePath(of: linkURI)
    let target = try cachePath(of: targetURI)
    guard symlink(target, link) == 0 else { throw FileSystemError.posix("Create cache symlink") }
  }

  static func setReadable(_ readable: Bool, folderURI: String) throws {
    let folder = try cachePath(of: folderURI)
    guard chmod(folder, readable ? 0o700 : 0o100) == 0 else { throw FileSystemError.posix("Change cache folder mode") }
  }

  private static func cachePath(of uri: String) throws -> String {
    let path = try URL.makeFileSystemURL(uri).path
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].path
    guard path.hasPrefix(caches + "/") else {
      throw FileSystemError(.invalidArgument, "Test fixtures must stay inside the cache directory")
    }
    return path
  }
}
