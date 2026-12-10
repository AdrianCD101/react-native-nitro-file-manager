package com.margelo.nitro.nitrofilemanager

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request

/** URL and header validation shared by downloads and uploads. */
internal object TransferRequests {
  fun url(value: String): HttpUrl = value.toHttpUrlOrNull()
    ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected an absolute http or https URL")

  fun builder(url: HttpUrl, headers: Map<String, String>?): Request.Builder {
    val builder = Request.Builder().url(url)
    try {
      headers?.forEach { (name, value) -> builder.header(name, value) }
    } catch (error: IllegalArgumentException) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, error.message ?: "Invalid request header", error)
    }
    return builder
  }
}
