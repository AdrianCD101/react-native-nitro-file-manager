package com.margelo.nitro.nitrofilemanager

internal fun HybridDirectoryListingSpec.resolve(): HybridDirectoryListing = this as? HybridDirectoryListing
  ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a listing created by this library")
