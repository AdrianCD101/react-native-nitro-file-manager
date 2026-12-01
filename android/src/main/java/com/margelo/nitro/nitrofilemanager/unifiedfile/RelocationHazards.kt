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
 * Rejects a copy or move whose resolved destination is its source, lies inside it, or contains
 * it, before anything is created, written or removed. Runs with or without `overwrite`.
 *
 * `file://` paths compare with each side's parent folders resolved through symlinks
 * ([JavaFileRelocation.checkHazards], ADR 0023). Provider documents
 * compare by authority and document ID, because one document can have several URIs: one per
 * tree that holds it, and a bare document URI. Expo fixed the same data loss by comparing
 * document IDs (expo/expo#53675); the idea is taken, not the code. Entries on different backends
 * are never compared.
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

  /**
   * Picked-tree entries. Each side's known parents are walked by document ID, which covers a
   * destination that does not exist yet. A folder source also needs the parents the walk cannot
   * see, such as those of an opaque document ID wrapped from a saved URI ([holdsBeyondWalk]).
   * [control] stops a search for them when the request stops.
   */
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
   * A bare document is a file whose URI shows no parents. Besides the same document, the hazard is
   * a picked folder that holds a bare source, which only the provider can answer (API 29 and
   * later). It is asked only when the listing that found the destination showed a folder, so a
   * call that would succeed makes no extra query and a loose answer cannot refuse a file-onto-file
   * overwrite. A provider that cannot answer leaves the folder in the way, which the copy rejects
   * itself (`alreadyExists`, or `isADirectory` with `overwrite`).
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

  /** The documents-provider URI behind a picked-tree entry or a bare document; null for anything else. */
  private fun providerDocument(file: UnifiedFile): Uri? {
    if (file is SAFDocumentFile) return file.documentOrNull()
    if (file !is ContentProviderFile) return null
    val uri = file.location.value
    return if (DocumentsContract.isDocumentUri(ApplicationContext.application(), uri)) uri else null
  }

  /** The documents of [file]'s known parents, nearest first. A parent that does not exist yet has none. */
  private fun parentDocuments(file: SAFDocumentFile): List<Uri> =
    generateSequence(file.parent) { it.parent }.mapNotNull { it.documentOrNull() }.toList()

  /**
   * Whether [ancestor] holds the first of [lineage] (a document, then its known parents, nearest
   * first) when the walk did not find it there. The provider answers on API 29 and later. Below
   * that, or when the provider's call fails, a walk that reaches as far up as [ancestor] can be
   * has decided ([walkDecides]), and otherwise a folder [ancestor] is listed in search of the
   * lineage; a file holds nothing and is left to the kind check. A failed search rejects with its
   * own code before anything changes, as ADR 0023 has a failed lookup do (ADR 0031).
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

  /**
   * Whether [document] is a folder, from one metadata query. A document with no row is not one;
   * a provider that returns no cursor rejects `ioError` rather than passing the check.
   */
  private fun isFolder(resolver: ContentResolver, document: Uri, control: FileReadControl): Boolean {
    control.beforeRead()
    val cursor = resolver.query(document, arrayOf(Document.COLUMN_MIME_TYPE), null, null, null, control.cancellationSignal)
      ?: throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider could not describe the document")
    cursor.use {
      return it.moveToFirst() && it.getString(it.getColumnIndexOrThrow(Document.COLUMN_MIME_TYPE)) == Document.MIME_TYPE_DIR
    }
  }

  /**
   * Whether [lineage] reaches as far up as [ancestor] can be. [ancestor] lies at or below its
   * tree's root, so a lineage that meets that root's own lineage has passed every place it could
   * be. A lineage that climbs past its own tree root comes from path-shaped IDs
   * ([SAFDocumentLineage]), which run to the top of the provider.
   */
  private fun walkDecides(lineage: List<Uri>, ancestor: Uri): Boolean {
    val ids = lineage.map { DocumentsContract.getDocumentId(it) }
    if (ids.indexOf(DocumentsContract.getTreeDocumentId(lineage.first())) in 0 until ids.lastIndex) return true
    val ancestorRoot = DocumentsContract.buildDocumentUriUsingTree(ancestor, DocumentsContract.getTreeDocumentId(ancestor))
    return generateSequence(ancestorRoot) { SAFDocumentLineage.of(ancestor, it).parentDocument }
      .any { DocumentsContract.getDocumentId(it) in ids }
  }

  /**
   * Whether this check may ask the provider (API 29 and later). Claimed by every picked-tree
   * check, so a skip armed for one relocation never outlives it.
   */
  private fun providerAnswers(): Boolean = !ChildDocumentCheckSeam.take() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

  private fun identity(document: Uri): Pair<String?, String> =
    Pair(document.authority, DocumentsContract.getDocumentId(document))

  /**
   * Whether the provider says [document] lies below [ancestor] (API 29 and later), or null when it
   * cannot be asked or its call fails. An answer, true or false, is believed: the framework calls
   * the same method for every tree URI, so a provider that serves a picked tree implements it. A
   * failed call leads [holdsBeyondWalk] to the search it makes below API 29.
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
