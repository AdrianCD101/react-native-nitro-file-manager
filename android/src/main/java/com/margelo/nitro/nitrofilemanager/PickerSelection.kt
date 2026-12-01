package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import android.net.Uri
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

/** Temporary workflow access only. Persistable flags are remembered, not exercised at pick time. */
internal object PickerSelection {
  fun entries(result: Intent?, directory: Boolean): List<UnifiedFile> {
    if (result == null) return emptyList()
    val uris = LinkedHashSet<Uri>()
    result.data?.let(uris::add)
    result.clipData?.let { clip ->
      for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let(uris::add)
    }
    return uris.map { uri ->
      if (uri.scheme != "content") {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "The picker returned an unsupported document URI")
      }
      val file = UnifiedFileResolver.resolve(uri.toString(), directory)
      PickerLiveAccess.remember(uri, result.flags)
      return@map file
    }
  }
}
