import Foundation
import UniformTypeIdentifiers

enum PickerMimeType {
  private static let pattern = try! NSRegularExpression(
    pattern: "\\A[A-Za-z0-9!#$&^_.+-]+/(\\*|[A-Za-z0-9!#$&^_.+-]+)\\z")

  static func validate(_ types: [String]?) throws -> [String] {
    let types = types ?? []
    for type in types {
      let range = NSRange(type.startIndex..<type.endIndex, in: type)
      guard pattern.firstMatch(in: type, range: range) != nil else {
        throw FileSystemError(.invalidArgument, "\"\(type)\" is not a MIME type such as image/png or image/*")
      }
    }
    return types.map { $0.lowercased() }
  }

  static func uniformTypes(_ types: [String]) throws -> [UTType] {
    if types.isEmpty { return [.item] }
    return try types.map { type in
      switch type {
      case "image/*": return .image
      case "video/*": return .movie
      case "audio/*": return .audio
      case "text/*": return .text
      default:
        // .data does not mean application/*: it would broaden the chooser to all
        // files. Unknown/dynamic UTTypes are likewise not supported filters.
        guard !type.hasSuffix("/*"), let uniform = UTType(mimeType: type),
          uniform.isDeclared, !uniform.isDynamic, uniform != .item, uniform != .content, uniform != .data,
          uniform.preferredMIMEType?.lowercased() == type else {
          throw FileSystemError(.invalidArgument, "iOS cannot represent the MIME filter \"\(type)\"")
        }
        return uniform
      }
    }
  }

  static func requireMatch(_ type: UTType?, filters: [String]) throws {
    guard !filters.isEmpty else { return }
    guard let type, type.isDeclared, !type.isDynamic,
      ![UTType.item, .content, .data, .text, .image, .audio, .movie, .audiovisualContent, .directory, .folder].contains(type),
      let mime = type.preferredMIMEType?.lowercased(),
      mime != "application/octet-stream", mime != "binary/octet-stream",
      !mime.contains("*"), mime.contains("/"),
      filters.contains(where: { filter in
        filter == mime || (filter.hasSuffix("/*") && mime.hasPrefix(String(filter.dropLast())))
      }) else {
      throw FileSystemError(.invalidArgument, "The selected file has no specific MIME type matching the requested filters")
    }
  }
}
