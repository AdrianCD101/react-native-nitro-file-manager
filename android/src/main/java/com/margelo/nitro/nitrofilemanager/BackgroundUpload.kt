package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.CompletableDeferred

/**
 * In-process state beside the stored record; [BackgroundUploads]' lock guards it. [arbiter]
 * decides cancel versus completion for every waiting promise (ADR-0001).
 */
internal class BackgroundUpload(val id: String, val jobId: Int) {
  /** Never handed to JS: each waiting promise's own operation forwards its cancel here. */
  val arbiter = HybridTransferOperation()
  val waiters = ArrayList<BackgroundUploadWaiter>()
  var run: BackgroundUploadRun? = null
  /** A notification Cancel keeps the outcome when no JS waits. */
  var cancelledByNotification = false
  /** Completed once the upload has an outcome and its record is stored or gone. */
  val ended = CompletableDeferred<Unit>()
  /** Null when this process began no snapshot. A job waits on it instead of writing another. */
  var snapshotWrite: CompletableDeferred<Unit>? = null

  /** Null once the snapshot is complete, and in a later process, which reads the stored URI. */
  var source: UnifiedFile? = null
    private set
  private var sourceAccess: AutoCloseable? = null

  fun adoptSource(file: UnifiedFile, access: AutoCloseable) {
    source = file
    sourceAccess = access
  }

  fun releaseSource() {
    val access = sourceAccess
    source = null
    sourceAccess = null
    access?.close()
  }
}
