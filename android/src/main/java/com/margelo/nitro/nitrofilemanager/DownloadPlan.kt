package com.margelo.nitro.nitrofilemanager

import okhttp3.HttpUrl

/** Everything one download knows before its request goes out. */
internal class DownloadPlan(
  val url: HttpUrl,
  val headers: Map<String, String>,
  val overwrite: Boolean,
  val resumable: Boolean,
  val target: DownloadTarget,
)
