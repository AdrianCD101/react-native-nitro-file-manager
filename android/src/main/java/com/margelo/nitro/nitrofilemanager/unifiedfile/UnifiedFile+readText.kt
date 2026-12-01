package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

/** Read the whole file as strict UTF-8. Invalid sequences fail with `ioError` rather than being replaced. */
fun UnifiedFile.readText(): String {
  val bytes = readFully()
  return try {
    StandardCharsets.UTF_8.newDecoder()
      .onMalformedInput(CodingErrorAction.REPORT)
      .onUnmappableCharacter(CodingErrorAction.REPORT)
      .decode(bytes)
      .toString()
  } catch (error: CharacterCodingException) {
    throw FileSystemException(FileSystemErrorCode.IO_ERROR, "File contents are not valid UTF-8", error)
  }
}
