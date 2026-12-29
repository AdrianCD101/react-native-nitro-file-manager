package com.margelo.nitro.nitrofilemanager

import okhttp3.Response

/** What a 2xx download reply means for the partial file. */
internal class DownloadReply private constructor(
  /** The body continues the partial file's bytes rather than replacing them. */
  val continues: Boolean,
  /** The whole file's length, counting kept bytes; null when the server did not say. */
  val total: Long?,
  val validator: String?,
  /** The file name for a Directory destination. */
  val name: String,
) {
  companion object {
    private val CONTENT_RANGE = Regex("""bytes (\d+)-\d+/(\d+|\*)""")
    private val UNSATISFIED_RANGE = Regex("""bytes \*/(\d+)""")

    /** [offset] is the partial file's length when the request asked for the rest of it, else 0. */
    fun of(response: Response, offset: Long): DownloadReply {
      val validator = validatorOf(response)
      val name = DownloadName.of(response)
      if (response.code != 206) {
        val length = response.body?.contentLength()?.takeIf { it >= 0 }
        return DownloadReply(continues = false, total = length, validator = validator, name = name)
      }
      val range = CONTENT_RANGE.matchEntire(response.header("Content-Range") ?: "")
      if (offset == 0L || range == null || range.groupValues[1].toLong() != offset) {
        throw FileSystemException(FileSystemErrorCode.NETWORK_ERROR, "The server sent a range the download did not ask for")
      }
      return DownloadReply(continues = true, total = range.groupValues[2].toLongOrNull(), validator = validator, name = name)
    }

    /** True when a 416 says the partial file of [offset] bytes already holds the whole file. */
    fun isAlreadyComplete(response: Response, offset: Long): Boolean {
      if (response.code != 416 || offset == 0L) return false
      val total = UNSATISFIED_RANGE.matchEntire(response.header("Content-Range") ?: "")?.groupValues?.get(1)
      return total?.toLongOrNull() == offset
    }

    /** Some servers ignore `If-Range` and offer the rest of a file that has changed (ADR-0024). */
    fun isOtherVersion(response: Response, offset: Long, validator: String?): Boolean {
      if (offset == 0L || validator == null) return false
      if (response.code != 206 && response.code != 416) return false
      val current = response.header(if (validator.startsWith("\"")) "ETag" else "Last-Modified") ?: return false
      return current != validator
    }

    /** `If-Range` needs a strong validator, so a weak `ETag` falls back to `Last-Modified`. */
    private fun validatorOf(response: Response): String? {
      val tag = response.header("ETag")?.takeIf { it.startsWith("\"") }
      return tag ?: response.header("Last-Modified")
    }
  }
}
