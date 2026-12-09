package com.margelo.nitro.nitrofilemanager

import android.os.PersistableBundle

/**
 * The title and description of a background transfer's notification, carried in its job's extras: the caller's
 * own title and description when given, else the file's name as the title.
 */
internal data class TransferNotificationText(
  /** The caller's title; it wins over every file name. */
  val title: String?,
  /** The caller's line under the title. */
  val description: String?,
  /** The file's name when the job was scheduled, when known by then. */
  val fileName: String?,
) {
  /** The title to show: the caller's, else [latestFileName] once the transfer knows it, else [fileName]. */
  fun titleFor(latestFileName: String?): String? = title ?: latestFileName ?: fileName

  fun putInto(extras: PersistableBundle) {
    extras.putString(EXTRA_TITLE, title)
    extras.putString(EXTRA_DESCRIPTION, description)
    extras.putString(EXTRA_FILE_NAME, fileName)
  }

  companion object {
    private const val EXTRA_TITLE = "notificationTitle"
    private const val EXTRA_DESCRIPTION = "notificationDescription"

    /** The file name's key from before the caller's words, so a job an older version scheduled still reads it. */
    private const val EXTRA_FILE_NAME = "title"

    fun from(extras: PersistableBundle) = TransferNotificationText(
      title = extras.getString(EXTRA_TITLE),
      description = extras.getString(EXTRA_DESCRIPTION),
      fileName = extras.getString(EXTRA_FILE_NAME),
    )
  }
}
