package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CompletableDeferred

/**
 * What this process knows about one active background download beyond its stored record: who
 * waits on it, whether a job is running it now, and the one arbiter that decides cancel versus
 * completion for every promise waiting on it (ADR-0001). [BackgroundDownloads]' lock guards the
 * mutable state.
 */
internal class BackgroundDownload(
  val id: String,
  val jobId: Int,
  /** The test holds the start claimed; a download the system started again has none. */
  val holds: TransferHolds,
) {
  /** Never handed to JS: each waiting promise's own operation forwards its cancel here. */
  val arbiter = HybridTransferOperation()
  val waiters = ArrayList<BackgroundDownloadWaiter>()
  /** The job execution running this download now, if any. */
  var run: BackgroundDownloadRun? = null
  /** The user pressed Cancel on the notification, so the outcome is kept when no JS waits. Read and written under the lock. */
  var cancelledByNotification = false
  /** Completed once the download has an outcome and its record is stored or gone. */
  val ended = CompletableDeferred<Unit>()
}
