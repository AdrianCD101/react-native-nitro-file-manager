package com.margelo.nitro.nitrofilemanager

import android.os.PersistableBundle

/** Carried in the job's extras: the caller's title and description, else the file's name. */
internal data class TransferNotificationText(
  val title: String?,
  val description: String?,
  /** As known when the job was scheduled. */
  val fileName: String?,
) {
  fun titleFor(latestFileName: String?): String? = title ?: latestFileName ?: fileName

  fun putInto(extras: PersistableBundle) {
    extras.putString(EXTRA_TITLE, title)
    extras.putString(EXTRA_DESCRIPTION, description)
    extras.putString(EXTRA_FILE_NAME, fileName)
  }

  companion object {
    private const val EXTRA_TITLE = "notificationTitle"
    private const val EXTRA_DESCRIPTION = "notificationDescription"

    /** The pre-caller-title key, so a job an older version scheduled still reads it. */
    private const val EXTRA_FILE_NAME = "title"

    fun from(extras: PersistableBundle) = TransferNotificationText(
      title = extras.getString(EXTRA_TITLE),
      description = extras.getString(EXTRA_DESCRIPTION),
      fileName = extras.getString(EXTRA_FILE_NAME),
    )
  }
}
