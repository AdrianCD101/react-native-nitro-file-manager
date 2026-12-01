import Foundation

extension EntryReference {
  /// Preserve the original location and lease rather than rebuilding a child from its URI.
  func resolve() throws -> any HybridFileSystemEntrySpec {
    if let entry, listing == nil, index == nil { return entry }
    if entry == nil, let listing, let index { return try listing.resolve().entry(index) }
    throw FileSystemError(.invalidArgument, "Invalid entry reference")
  }

  func resolveFile() throws -> any HybridFileSpec {
    guard let file = try resolve() as? any HybridFileSpec else {
      throw FileSystemError(.invalidArgument, "Expected a file created by this library")
    }
    return file
  }
}
