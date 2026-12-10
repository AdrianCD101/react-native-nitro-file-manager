package com.margelo.nitro.nitrofilemanager.unifiedfile

import android.content.ContentResolver
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import com.margelo.nitro.nitrofilemanager.ApplicationContext
import com.margelo.nitro.nitrofilemanager.ChildDocumentCheckSeam
import com.margelo.nitro.nitrofilemanager.FileSystemErrorCode
import com.margelo.nitro.nitrofilemanager.FileSystemException
import com.margelo.nitro.nitrofilemanager.PickerDocumentAncestry

/**
 * Provider documents compare by authority and ID, as one document has a URI per tree that holds
 * it (idea, not code, from expo/expo#53675). Different backends are never compared.
 */
internal object RelocationHazards {
  fun check(source: UnifiedFile, destination: UnifiedFile, sourceIsDirectory: Boolean, control: FileReadControl) {
    val from = (source as? AccessLeasedFile)?.delegate ?: source
    val to = (destination as? AccessLeasedFile)?.delegate ?: destination
    when {
      from is JavaFile && to is JavaFile ->
        JavaFileRelocation.checkHazards(from.location.path, to.location.path, sourceIsDirectory)
      from is SAFDocumentFile && to is SAFDocumentFile -> checkTree(from, to, sourceIsDirectory, control)
      isProviderBacked(from) && isProviderBacked(to) -> checkDocument(from, to)
    }
  }

  private fun isProviderBacked(file: UnifiedFile): Boolean = file is SAFDocumentFile || file is ContentProviderFile

  /** A folder source also needs the parents the walk cannot see, as of an opaque ID. */
  private fun checkTree(source: SAFDocumentFile, destination: SAFDocumentFile, sourceIsDirectory: Boolean, control: FileReadControl) {
    val providerAnswers = providerAnswers()
    // A source that does not exist has nothing to lose; the copy or move rejects it itself.
    val sourceDocument = source.documentOrNull() ?: return
    val sourceIdentity = identity(sourceDocument)
    val destinationDocument = destination.documentOrNull()
    if (destinationDocument != null) {
      val destinationIdentity = identity(destinationDocument)
      if (destinationIdentity == sourceIdentity) RelocationHazard.SAME_ENTRY.reject()
      // Only a folder source asks the provider: a folder destination for a file source fails the
      // kind check before anything changes, and a loose provider answer must not refuse it.
      val sourceAndParents = listOf(sourceDocument) + parentDocuments(source)
      val holdsSource = sourceAndParents.any { identity(it) == destinationIdentity } ||
        (sourceIsDirectory && holdsBeyondWalk(destinationDocument, sourceAndParents, providerAnswers, control))
      if (holdsSource) RelocationHazard.DESTINATION_CONTAINS_SOURCE.reject()
    }
    if (!sourceIsDirectory) return
    val destinationAndParents = listOfNotNull(destinationDocument) + parentDocuments(destination)
    val insideSource = destinationAndParents.any { identity(it) == sourceIdentity } ||
      holdsBeyondWalk(sourceDocument, destinationAndParents, providerAnswers, control)
    if (insideSource) RelocationHazard.DESTINATION_INSIDE_SOURCE.reject()
  }

  /**
   * Only the provider (API 29+) knows if a picked folder holds a bare source. It is asked only when
   * the listing showed a folder, so a loose answer cannot refuse a file-onto-file overwrite.
   */
  private fun checkDocument(source: UnifiedFile, destination: UnifiedFile) {
    val from = providerDocument(source)
    val to = providerDocument(destination)
    val same = if (from != null && to != null) {
      identity(from) == identity(to)
    } else {
      source is ContentProviderFile && destination is ContentProviderFile && source.uri == destination.uri
    }
    if (same) RelocationHazard.SAME_ENTRY.reject()
    val holdsSource = from != null && to != null && source is ContentProviderFile &&
      destination is SAFDocumentFile && destination.listedKind == EntryKind.DIRECTORY && providerContains(to, from) == true
    if (holdsSource) RelocationHazard.DESTINATION_CONTAINS_SOURCE.reject()
  }

  private fun providerDocument(file: UnifiedFile): Uri? {
    if (file is SAFDocumentFile) return file.documentOrNull()
    if (file !is ContentProviderFile) return null
    val uri = file.location.value
    return if (DocumentsContract.isDocumentUri(ApplicationContext.application(), uri)) uri else null
  }

  /** Nearest first; a parent that does not exist yet is skipped. */
  private fun parentDocuments(file: SAFDocumentFile): List<Uri> =
    generateSequence(file.parent) { it.parent }.mapNotNull { it.documentOrNull() }.toList()

  /**
   * The provider answers on API 29 and later; otherwise a folder [ancestor] is searched unless the
   * walk decided. A failed search rejects before anything changes (ADR 0023, ADR 0031).
   */
  private fun holdsBeyondWalk(ancestor: Uri, lineage: List<Uri>, providerAnswers: Boolean, control: FileReadControl): Boolean {
    val document = lineage.firstOrNull() ?: return false
    if (providerAnswers) providerContains(ancestor, document)?.let { return it }
    if (ancestor.authority != document.authority || walkDecides(lineage, ancestor)) return false
    val targets = lineage.mapTo(HashSet()) { DocumentsContract.getDocumentId(it) }
    val resolver = ApplicationContext.application().contentResolver
    return ContentProviderErrors.map("Check the relocation's folders") {
      isFolder(resolver, ancestor, control) &&
        PickerDocumentAncestry.contains(resolver, ancestor, DocumentsContract.getDocumentId(ancestor), targets, control)
    }
  }

  /** No cursor rejects `ioError` rather than passing the check. */
  private fun isFolder(resolver: ContentResolver, document: Uri, control: FileReadControl): Boolean {
    control.beforeRead()
    val cursor = resolver.query(document, arrayOf(Document.COLUMN_MIME_TYPE), null, null, null, control.cancellationSignal)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider could not describe the document")
    cursor.use {
      return it.moveToFirst() && it.getString(it.getColumnIndexOrThrow(Document.COLUMN_MIME_TYPE)) == Document.MIME_TYPE_DIR
    }
  }

  /**
   * [ancestor] lies at or below its tree's root, so a lineage that meets the root's lineage, or
   * climbs past its own root (path-shaped IDs), has passed every place it could be.
   */
  private fun walkDecides(lineage: List<Uri>, ancestor: Uri): Boolean {
    val ids = lineage.map { DocumentsContract.getDocumentId(it) }
    if (ids.indexOf(DocumentsContract.getTreeDocumentId(lineage.first())) in 0 until ids.lastIndex) return true
    val ancestorRoot = DocumentsContract.buildDocumentUriUsingTree(ancestor, DocumentsContract.getTreeDocumentId(ancestor))
    return generateSequence(ancestorRoot) { SAFDocumentLineage.of(ancestor, it).parentDocument }
      .any { DocumentsContract.getDocumentId(it) in ids }
  }

  /** Every picked-tree check claims the seam, so a skip armed for one relocation dies with it. */
  private fun providerAnswers(): Boolean = !ChildDocumentCheckSeam.take() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  private fun identity(document: Uri): Pair<String?, String> =
    Pair(document.authority, DocumentsContract.getDocumentId(document))

  /**
   * Null when it cannot be asked or fails. An answer is believed: the framework calls it for every
   * tree URI, so a provider serving a picked tree implements it.
   */
  private fun providerContains(ancestor: Uri, document: Uri): Boolean? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
    if (ancestor.authority != document.authority) return false
    try {
      return DocumentsContract.isChildDocument(ApplicationContext.application().contentResolver, ancestor, document)
    } catch (_: Exception) {
      return null
    }
  }
}
