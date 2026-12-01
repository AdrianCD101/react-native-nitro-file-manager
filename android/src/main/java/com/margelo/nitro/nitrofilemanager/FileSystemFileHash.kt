package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import java.security.MessageDigest

internal object FileSystemFileHash {
  /** Digest the file in bounded chunks and return lowercase hex; memory stays at one read buffer. */
  fun digest(file: UnifiedFile, algorithm: HashAlgorithm, steps: RequestSteps): String {
    val digest = MessageDigest.getInstance(
      when (algorithm) {
        HashAlgorithm.MD5 -> "MD5"
        HashAlgorithm.SHA1 -> "SHA-1"
        HashAlgorithm.SHA256 -> "SHA-256"
        HashAlgorithm.SHA512 -> "SHA-512"
      },
    )
    file.forEachChunk(steps.readControl) { chunk ->
      val count = chunk.remaining()
      digest.update(chunk)
      steps.afterChunk(count)
    }
    val output = StringBuilder()
    for (byte in digest.digest()) {
      val value = byte.toInt() and 0xff
      output.append(HEX[value ushr 4]).append(HEX[value and 0x0f])
    }
    return output.toString()
  }

  private val HEX = "0123456789abcdef".toCharArray()
}
