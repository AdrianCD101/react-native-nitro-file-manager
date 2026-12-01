import Foundation

extension Bundle {
  var fileSystemSharedContainers: [String: String] {
    guard let groups = object(forInfoDictionaryKey: "NitroFileManagerAppGroups") as? [String] else {
      return [:]
    }

    var containers: [String: String] = [:]
    for group in groups {
      // Info.plist supplies identifiers, not access. The matching app-group entitlement is required.
      if let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) {
        containers[group] = URL(
          fileURLWithPath: directory.standardizedFileURL.path,
          isDirectory: true
        ).absoluteString
      }
    }
    return containers
  }
}
