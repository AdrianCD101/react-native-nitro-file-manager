package com.nitrofilemanagerexample

import android.content.Context
import android.provider.DocumentsContract.Document
import java.io.File

/**
 * Provider faults armed through files in cacheDir/harness-copy-faults; each `next-*` file fires
 * once and is deleted:
 *
 * - `next-rename`: `fail` or `suffix` for the next rename.
 * - `next-metadata`: `<failure> <skip> <documentId>`. After `skip` normal answers, the next
 *   query for that document throws (`throw`, `deny`) or returns no cursor (`nocursor`).
 * - `next-listing`: a document ID the next child listing leaves out, as a loading cloud folder.
 * - `next-is-child`: a folder ID; the next `isChildDocument` call about it throws.
 *
 * The metadata, listing and is-child faults are synchronized: provider calls arrive on several
 * threads, and each must consume a fault whole.
 */
internal object HarnessCopyFaults {
  fun flags(context: Context?, file: File, flags: Int): Int {
    var result = flags
    if (control(context, "omit-rename").exists()) result = result and Document.FLAG_SUPPORTS_RENAME.inv()
    if (!file.name.startsWith(".nfm-copy-") && control(context, "omit-delete").exists()) {
      result = result and Document.FLAG_SUPPORTS_DELETE.inv()
    }
    return result
  }

  fun rename(context: Context?, displayName: String): String {
    if (control(context, "omit-rename").exists()) throw UnsupportedOperationException("Harness rename is unsupported")
    val next = control(context, "next-rename")
    if (!next.exists()) return displayName
    val action = next.readText()
    check(next.delete()) { "Could not consume the next rename fault" }
    return when (action) {
      "fail" -> throw UnsupportedOperationException("Harness injected rename failure")
      "suffix" -> "$displayName-provider"
      else -> error("Unknown rename fault: $action")
    }
  }

  /** False means no cursor. */
  @Synchronized
  fun metadata(context: Context?, documentId: String): Boolean {
    val next = control(context, "next-metadata")
    if (!next.exists()) return true
    val fields = next.readText().split(' ', limit = 3)
    check(fields.size == 3) { "Malformed metadata fault: ${fields.joinToString(" ")}" }
    val (failure, skip, target) = fields
    if (target != documentId) return true
    val remaining = skip.toInt()
    if (remaining > 0) {
      next.writeText("$failure ${remaining - 1} $target")
      return true
    }
    check(next.delete()) { "Could not consume the next metadata fault" }
    when (failure) {
      "throw" -> throw IllegalStateException("Harness injected metadata failure for $documentId")
      "deny" -> throw SecurityException("Harness injected metadata denial for $documentId")
      "nocursor" -> return false
      else -> error("Unknown metadata fault: $failure")
    }
  }

  @Synchronized
  fun omitsFromListing(context: Context?, documentId: String): Boolean {
    val next = control(context, "next-listing")
    if (!next.exists() || next.readText() != documentId) return false
    check(next.delete()) { "Could not consume the next listing fault" }
    return true
  }

  /**
   * Keyed by folder rather than the next call: the framework's own tree checks ask about the tree
   * root on every request.
   */
  @Synchronized
  fun requireChildCheck(context: Context?, parentDocumentId: String) {
    val next = control(context, "next-is-child")
    if (!next.exists() || next.readText() != parentDocumentId) return
    check(next.delete()) { "Could not consume the next isChildDocument fault" }
    throw IllegalStateException("Harness injected isChildDocument failure for $parentDocumentId")
  }

  fun requireDelete(context: Context?, file: File) {
    if (!file.name.startsWith(".nfm-copy-") && control(context, "omit-delete").exists()) {
      throw UnsupportedOperationException("Harness delete is unsupported")
    }
  }

  private fun control(context: Context?, name: String): File {
    val cache = requireNotNull(context) { "Provider is not attached to a context" }.cacheDir
    return File(File(cache, "harness-copy-faults"), name)
  }
}
