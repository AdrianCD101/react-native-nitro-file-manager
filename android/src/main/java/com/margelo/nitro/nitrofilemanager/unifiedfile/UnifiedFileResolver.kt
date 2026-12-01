package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.ContentUri
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.FileUri
import com.margelo.nitro.nitrofilemanager.PickerGrantIdentity

/** Scheme dispatch from a JS-supplied URI to its backend. */
object UnifiedFileResolver {
  /**
   * Resolve a file URI. [isDirectory] selects the trailing-slash spelling for the
   * path-shaped schemes; a generic content provider has no directories, so a
   * `content://` Directory is rejected here, before any provider call.
   */
  fun resolve(uri: String, isDirectory: Boolean = false): UnifiedFile = when (FileUri.schemeOf(uri)) {
    "asset" -> AssetFile(FileUri.parse(uri, isDirectory, scheme = "asset"))
    "content" -> {
      val parsed = ContentUri.parse(uri)
      val backend = when {
        // A Storage Access Framework tree: directories, children, and creation are real here.
        PickerGrantIdentity.isTree(parsed.value) -> SAFDocumentFile(parsed.value)
        isDirectory -> throw FileSystemException(
          FileSystemErrorCode.UNSUPPORTED_SCHEME,
          "A content:// URI addresses a single document; directories are not supported for this scheme",
        )
        else -> ContentProviderFile(parsed)
      }
      AccessLeasedFile(backend, parsed.value)
    }
    else -> JavaFile(FileUri.parse(uri, isDirectory))
  }
}
