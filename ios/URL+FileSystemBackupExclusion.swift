import Foundation

extension URL {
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
