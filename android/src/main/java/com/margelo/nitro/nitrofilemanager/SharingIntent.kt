package com.margelo.nitro.nitrofilemanager

import android.content.ClipData
import android.content.ClipDescription
import android.content.Intent
import android.net.Uri

internal object SharingIntent {
  fun create(uris: List<Uri>, sources: List<SharingSource>, text: String?, subject: String?): Intent {
    val types = sources.map { it.mime }.distinct()
    val intent = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
    intent.type = if (types.size == 1) types[0] else "*/*"
    if (uris.size == 1) intent.putExtra(Intent.EXTRA_STREAM, uris[0])
    else intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
    if (text != null) intent.putExtra(Intent.EXTRA_TEXT, text)
    if (subject != null) intent.putExtra(Intent.EXTRA_SUBJECT, subject)
    val clip = ClipData(ClipDescription("Shared files", types.toTypedArray()), ClipData.Item(uris[0]))
    uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
    intent.clipData = clip
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return intent
  }
}
