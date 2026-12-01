package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile
import kotlinx.coroutines.CompletableDeferred

/**
 * What this process knows about one active background upload beyond its stored record: who
 * waits on it, whether a job is running it now, the file the start was given, and the one
 * arbiter that decides cancel versus completion for every promise waiting on it (ADR-0001).
 * [BackgroundUploads]' lock guards the mutable state.
 */
internal class BackgroundUpload(val id: String, val jobId: Int) {
  /** Never handed to JS: each waiting promise's own operation forwards its cancel here. */
  val arbiter = HybridTransferOperation()
  val waiters = ArrayList<BackgroundUploadWaiter>()
  /** The job execution running this upload now, if any. */
  var run: BackgroundUploadRun? = null
  /** The user pressed Cancel on the notification, so the outcome is kept when no JS waits. Read and written under the lock. */
  var cancelledByNotification = false
  /** Completed once the upload has an outcome and its record is stored or gone. */
  val ended = CompletableDeferred<Unit>()
  /**
   * Completed once the snapshot the start began in this process is written or has failed; null
   * when this process began none. A job waits for it rather than writing a second one.
   */
  var snapshotWrite: CompletableDeferred<Unit>? = null

  /**
   * The file the start in this process was given, until the snapshot is complete. An upload a
   * later process found has none and reads the stored source URI.
   */
  var source: UnifiedFile? = null
    private set
  private var sourceAccess: AutoCloseable? = null

  /** Keeps [file] and the picked access held for it until [releaseSource]. */
  fun adoptSource(file: UnifiedFile, access: AutoCloseable) {
    source = file
    sourceAccess = access
  }

  /** Ends the picked access held for the source; the snapshot no longer needs it. */
  fun releaseSource() {
    val access = sourceAccess
    source = null
    sourceAccess = null
    access?.close()
  }
}
