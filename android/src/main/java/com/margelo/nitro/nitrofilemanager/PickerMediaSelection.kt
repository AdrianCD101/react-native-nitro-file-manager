package com.margelo.nitro.nitrofilemanager

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import kotlin.math.floor

/**
 * What the photo picker offers and how many items a media pick imports (ADR-0043). Intents and
 * results go through androidx's contracts, which choose the system photo picker, Google Play's
 * backport, or the file chooser fallback.
 */
internal class PickerMediaSelection(request: NitroFileManagerPickMediaRequest?, multiple: Boolean) {
  private val mediaType: PickVisualMedia.VisualMediaType

  /** The MIME filters each picked source is checked against, as for document picks. */
  val filters: List<String>

  /** Whether the single-choice picker shows: `pickMediaFile`, or `limit: 1`. */
  private val single: Boolean

  /** The most items the import takes. The file chooser fallback cannot cap the selection itself. */
  private val maxCount: Int

  init {
    // An empty list means both kinds, as an empty MIME filter means none for document picks.
    val kinds = request?.kinds.orEmpty().toSet()
    val images = kinds.isEmpty() || NitroFileManagerMediaKind.IMAGE in kinds
    val videos = kinds.isEmpty() || NitroFileManagerMediaKind.VIDEO in kinds
    mediaType = when {
      images && !videos -> PickVisualMedia.ImageOnly
      videos && !images -> PickVisualMedia.VideoOnly
      else -> PickVisualMedia.ImageAndVideo
    }
    filters = listOfNotNull("image/*".takeIf { images }, "video/*".takeIf { videos })
    val limit = request?.limit?.let { wholeLimit(it) }
    single = !multiple || limit == 1
    maxCount = if (single) 1 else limit ?: Int.MAX_VALUE
  }

  fun createIntent(context: Context): Intent {
    val request = PickVisualMediaRequest.Builder().setMediaType(mediaType).build()
    if (single) return PickVisualMedia().createIntent(context, request)
    return multipleContract().createIntent(context, request)
  }

  /** The picked URIs, at most [maxCount] of them, in no promised order. Empty for a dismissal. */
  fun parse(result: Intent?): List<Uri> {
    if (result == null) return emptyList()
    val uris = if (single) {
      listOfNotNull(PickVisualMedia().parseResult(Activity.RESULT_OK, result))
    } else {
      multipleContract().parseResult(Activity.RESULT_OK, result)
    }
    return uris.distinct().take(maxCount)
  }

  /** The system photo picker refuses more than its own maximum, so a larger limit allows that maximum. */
  private fun multipleContract(): PickMultipleVisualMedia =
    PickMultipleVisualMedia(minOf(maxCount, systemPickerMaxItems() ?: Int.MAX_VALUE))

  private companion object {
    fun wholeLimit(limit: Double): Int {
      if (!limit.isFinite() || limit < 1 || limit != floor(limit)) {
        throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "limit must be a whole number of 1 or more")
      }
      return if (limit >= Int.MAX_VALUE) Int.MAX_VALUE else limit.toInt()
    }

    /** The system photo picker's maximum, or null where it is absent (Google Play's backport or the file chooser). */
    @SuppressLint("NewApi") // ACTION_PICK_IMAGES exists from API 33, and on API 30-32 from R extension 2.
    fun systemPickerMaxItems(): Int? {
      val available = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ||
        (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2)
      return if (available) MediaStore.getPickImagesMaxLimit() else null
    }
  }
}
