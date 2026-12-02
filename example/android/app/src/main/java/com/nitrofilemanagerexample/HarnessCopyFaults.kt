package com.nitrofilemanagerexample

import android.content.Context
import android.provider.DocumentsContract.Document
import java.io.File

/**
 * Example-only provider faults, armed through files in cacheDir/harness-copy-faults. Each
 * `next-*` file is one fault, deleted when it fires:
 *
 * - `next-rename`: `fail` or `suffix` for the next rename.
 * - `next-metadata`: `<failure> <skip> <documentId>`. After `skip` normal answers, the next
 *   metadata query for that document throws `IllegalStateException` (`throw`) or
 *   `SecurityException` (`deny`), or returns no cursor (`nocursor`).
 * - `next-listing`: a document ID. The next child listing that holds it leaves it out, as a
 *   cloud folder that is still loading does.
 * - `next-is-child`: a folder's document ID. The next `isChildDocument` call about that folder
 *   throws `IllegalStateException`.
 *
 * The metadata and listing faults are synchronized: provider calls can arrive on several threads,
 * and each call must read and consume a fault file whole.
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

  /**
   * Whether the metadata query for [documentId] gets a cursor. An armed `next-metadata` fault
   * naming it counts down its normal answers, then fires once: `throw` and `deny` throw here and
   * `nocursor` returns false.
   */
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

  /** Whether a child listing leaves out [documentId]: once, when an armed `next-listing` fault names it. */
  @Synchronized
  fun omitsFromListing(context: Context?, documentId: String): Boolean {
    val next = control(context, "next-listing")
    if (!next.exists() || next.readText() != documentId) return false
    check(next.delete()) { "Could not consume the next listing fault" }
    return true
  }

  /**
   * Throws `IllegalStateException` once, when an armed `next-is-child` fault names
   * [parentDocumentId]. The fault names a folder instead of firing on the next call, because the
   * framework's own tree checks ask about the tree root on every request.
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
