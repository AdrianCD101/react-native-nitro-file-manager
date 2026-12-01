package com.margelo.nitro.nitrofilemanager

import okhttp3.Response

/** The file name a reply gives a Directory download. */
internal object DownloadName {
  private const val FALLBACK = "download"

  /**
   * `Content-Disposition`, then the last segment of the final URL's path, then `download`. A
   * slash becomes `_` and NUL is dropped so the name stays one path component; its Unicode form
   * is kept.
   */
  fun of(response: Response): String {
    val fromHeader = ContentDisposition.fileName(response.header("Content-Disposition"))
    val fromUrl = response.request.url.pathSegments.lastOrNull { it.isNotEmpty() }
    val name = (fromHeader ?: fromUrl ?: "").replace('/', '_').filterNot { it.code == 0 }
    return if (name.isEmpty() || name == "." || name == "..") FALLBACK else name
  }
}
