package com.margelo.nitro.nitrofilemanager

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import com.margelo.nitro.nitrofilemanager.unifiedfile.AssetFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.JavaFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Worker-only preflight over the captured source. Never stages or edits it. */
internal object OpenIntent {
  fun create(source: UnifiedFile): Intent {
    if (source is AssetFile) throw FileSystemException(
      FileSystemErrorCode.UNSUPPORTED_SCHEME, "Copy the asset:// file to a file:// location before opening it in another app",
    )
    if (source.fileMetadata() == null) throw FileSystemException(FileSystemErrorCode.NOT_FOUND, "The file to open does not exist")
    val uri = Uri.parse(if (source is JavaFile) NitroFileManagerFileProvider.uriFor(source) else source.uri)
    val intent = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, source.mimeType ?: "application/octet-stream")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    intent.clipData = ClipData.newRawUri("Opened file", uri)
    // Resolve the inner typed intent, not the chooser, which can exist with no viewers.
    if (intent.resolveActivity(ApplicationContext.application().packageManager) == null) {
      throw FileSystemException(FileSystemErrorCode.NO_HANDLER, "No installed app can open this file")
    }
    return intent
  }
}
