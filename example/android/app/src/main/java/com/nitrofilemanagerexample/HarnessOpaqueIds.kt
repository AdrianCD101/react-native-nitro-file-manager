package com.nitrofilemanagerexample

/**
 * Example-only opaque document IDs for the second tree of [HarnessDocumentsProvider],
 * `content://com.nitrofilemanagerexample.documents/tree/opaque`, backed by
 * `cacheDir/harness-saf-opaque/`. Its root is `opaque`, and every document below it is `opaque-`
 * followed by the hex of its UTF-8 path. An ID holds no `/` and no `:`, so it reveals no parent,
 * as a cloud provider's IDs do. The encoding keeps no state, and the provider can still
 * place every document for `isChildDocument`.
 */
internal object HarnessOpaqueIds {
  const val ROOT_ID = "opaque"
  const val BACKING_DIRECTORY = "harness-saf-opaque"
  private const val PREFIX = "opaque-"

  /** The path below the opaque root, empty for the root itself; null for an ID outside this tree. */
  fun relativePath(documentId: String): String? {
    if (documentId == ROOT_ID) return ""
    if (!documentId.startsWith(PREFIX)) return null
    val hex = documentId.removePrefix(PREFIX)
    if (hex.isEmpty() || hex.length % 2 != 0) return null
    val bytes = ByteArray(hex.length / 2)
    for (index in bytes.indices) {
      val byte = hex.substring(index * 2, index * 2 + 2).toIntOrNull(16) ?: return null
      bytes[index] = byte.toByte()
    }
    return String(bytes, Charsets.UTF_8)
  }

  /** The ID of [name] inside the opaque folder [parentId]. */
  fun child(parentId: String, name: String): String {
    val parent = requireNotNull(relativePath(parentId)) { "Not an opaque document: $parentId" }
    return idOf(if (parent.isEmpty()) name else "$parent/$name")
  }

  /** The ID [documentId] takes when it is renamed to [name] in its folder. */
  fun renamed(documentId: String, name: String): String {
    val path = requireNotNull(relativePath(documentId)) { "Not an opaque document: $documentId" }
    return idOf(if ('/' in path) "${path.substringBeforeLast('/')}/$name" else name)
  }

  private fun idOf(relativePath: String): String =
    PREFIX + relativePath.toByteArray(Charsets.UTF_8).joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
}
