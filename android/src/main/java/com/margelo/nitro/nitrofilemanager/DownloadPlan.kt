package com.margelo.nitro.nitrofilemanager

import okhttp3.HttpUrl

internal class DownloadPlan(
  val url: HttpUrl,
  val headers: Map<String, String>,
  val overwrite: Boolean,
  val resumable: Boolean,
  val target: DownloadTarget,
)
