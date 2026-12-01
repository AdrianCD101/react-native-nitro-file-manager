import Foundation

enum PickerToken {
  private static let prefix = "nfm-picker:2:ios:"

  static func encode(_ id: String) -> String { prefix + id }

  static func parse(_ token: String) throws -> String {
    guard token.hasPrefix(prefix) else { throw invalid() }
    let id = String(token.dropFirst(prefix.count))
    // UUID(uuidString:) alone also accepts spellings outside our wire contract.
    guard id.utf8.count == 36, let uuid = UUID(uuidString: id),
      uuid.uuidString.lowercased() == id else { throw invalid() }
    return id
  }

  private static func invalid() -> FileSystemError {
    FileSystemError(.invalidArgument, "Expected an iOS picker registration token (version 2)")
  }
}
