import Foundation

/// Portable single components and extension-preserving name-clash suffixes.
enum PublishName {
  /// The longest published name, in UTF-8 bytes, on both platforms. Android keeps no more: MediaStore
  /// writes a pending copy under a 20-byte `.pending-<expiry>-` prefix, and adds ` (1)` to that pending
  /// name when a same-name publish is still pending, within the 255-byte component limit.
  static let nameByteLimit = 231

  /// The longest `folder`, in UTF-8 bytes: one path component.
  static let folderByteLimit = 255

  /// Accepts a published file name that both platforms keep exactly as given.
  static func validate(name: String) throws {
    try validate(name, role: "name", byteLimit: nameByteLimit)
  }

  /// Accepts the single folder a copy is published into.
  static func validate(folder: String) throws {
    try validate(folder, role: "folder", byteLimit: folderByteLimit)
  }

  static func candidate(_ name: String, index: Int) throws -> String {
    if index == 0 { return name }
    let dot = name.lastIndex(of: ".").flatMap { $0 == name.startIndex ? nil : $0 } ?? name.endIndex
    var stem = String(name[..<dot])
    let suffix = " (\(index))"
    let extensionPart = String(name[dot...])
    let budget = 255 - (suffix + extensionPart).utf8.count
    guard budget > 0 else { throw FileSystemError(.invalidPath, "Publish extension leaves no room for a clash suffix") }
    while stem.utf8.count > budget { stem.removeLast() }
    return stem + suffix + extensionPart
  }

  private static func validate(_ component: String, role: String, byteLimit: Int) throws {
    try FileSystemEntryName.validate(component)
    guard !component.contains("\\") else {
      throw FileSystemError(.invalidPath, "Publish \(role) must contain no separators")
    }
    guard component.utf8.count <= byteLimit else {
      throw FileSystemError(.invalidPath, "Publish \(role) must fit in \(byteLimit) UTF-8 bytes")
    }
  }
}
