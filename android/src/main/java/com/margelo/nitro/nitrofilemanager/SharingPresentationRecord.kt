package com.margelo.nitro.nitrofilemanager

import android.content.Intent

/** Test-seam record of what a share or open intent hands the OS. */
internal object SharingPresentationRecord {
  /** [names] and [mimes] are the staged attachments in request order. */
  fun share(intent: Intent, names: List<String>, mimes: List<String>, text: String?, subject: String?) =
    SharePresentation(
      kind = SharePresentationKind.SHARE,
      items = Array(names.size) { SharePresentationItem(names[it], mimes[it]) },
      activityItemCount = names.size.toDouble(),
      text = text,
      subject = subject,
      subjectWrapped = false,
      intentAction = intent.action,
      intentType = intent.type,
      excludedActivityTypes = null,
    )

  fun open(intent: Intent) = SharePresentation(
    kind = SharePresentationKind.OPEN,
    items = arrayOf(SharePresentationItem(intent.data?.lastPathSegment ?: "", intent.type)),
    activityItemCount = 1.0,
    text = null,
    subject = null,
    subjectWrapped = false,
    intentAction = intent.action,
    intentType = intent.type,
    excludedActivityTypes = null,
  )
}
