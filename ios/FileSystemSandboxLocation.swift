import Foundation

/// Relocatable app-container identity. No security-scope acquisition is persisted
/// for locations the app already owns through its sandbox/entitlements.
struct FileSystemSandboxLocation: Codable {
  let container: String
  let relativePath: String

  static func capture(_ url: URL) throws -> FileSystemSandboxLocation? {
    let resolved = url.resolvingSymlinksInPath()
    for (name, root) in containers() {
      if let relative = try? FileSystemPath.relative(resolved, to: root.resolvingSymlinksInPath()) {
        return FileSystemSandboxLocation(container: name, relativePath: relative)
      }
    }
    return nil
  }

  func resolve(isDirectory: Bool) throws -> URL {
    guard let root = Self.containers().first(where: { $0.0 == container })?.1 else {
      throw FileSystemError(.permissionDenied, "The saved app container is no longer available")
    }
    return try FileSystemPath.child(relativePath, of: root, isDirectory: isDirectory)
  }

  private static func containers() -> [(String, URL)] {
    var result = [("home", URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)),
      ("bundle", Bundle.main.bundleURL)]
    for (group, uri) in Bundle.main.fileSystemSharedContainers.sorted(by: { $0.key < $1.key }) {
      if let url = URL(string: uri) { result.append(("group:" + group, url)) }
    }
    return result
  }
}
