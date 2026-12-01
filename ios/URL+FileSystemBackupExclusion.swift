import Foundation

extension URL {
  /// Set `isExcludedFromBackupKey` on an existing directory or file.
  func setFileSystemExcludedFromBackup(_ excluded: Bool) throws {
    var url = self
    var values = URLResourceValues()
    values.isExcludedFromBackup = excluded
    do {
      try url.setResourceValues(values)
    } catch {
      throw FileSystemError.convert(error)
    }
  }
}
