import NitroModules

extension HybridDirectoryListingSpec_protocol {
  func resolve() throws -> HybridDirectoryListing {
    guard let listing = self as? HybridDirectoryListing else {
      throw FileSystemError(.invalidArgument, "Expected a listing created by this library")
    }
    return listing
  }
}
