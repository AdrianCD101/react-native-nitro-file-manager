package com.margelo.nitro.nitrofilemanager

/** Resolve a generated listing spec to this library's indexed listing implementation. */
internal fun HybridDirectoryListingSpec.resolve(): HybridDirectoryListing = this as? HybridDirectoryListing
  ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a listing created by this library")
