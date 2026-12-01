package com.margelo.nitro.nitrofilemanager

import java.util.UUID

internal object PickerToken {
  private const val PREFIX = "nfm-picker:2:android:"
  private val spelling = Regex("nfm-picker:2:android:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
  fun createId(): String = UUID.randomUUID().toString()
  fun encode(id: String): String = PREFIX + id
  fun decode(token: String): String {
    // matches() rejects whitespace, extra suffixes, uppercase, abbreviated UUIDs,
    // legacy payloads, and every incompatible platform/version before any storage IO.
    if (!spelling.matches(token)) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Unrecognized or incompatible picker registration token")
    }
    return token.substring(PREFIX.length)
  }
}
