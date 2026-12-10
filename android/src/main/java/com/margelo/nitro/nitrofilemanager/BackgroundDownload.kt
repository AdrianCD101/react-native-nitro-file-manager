package com.margelo.nitro.nitrofilemanager

import kotlinx.coroutines.CompletableDeferred

/**
 * In-process state beside the stored record; [BackgroundDownloads]' lock guards it. [arbiter]
 * decides cancel versus completion for every waiting promise (ADR-0001).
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
  var run: BackgroundDownloadRun? = null
  /** A notification Cancel keeps the outcome when no JS waits. */
  var cancelledByNotification = false
  /** Completed once the download has an outcome and its record is stored or gone. */
  val ended = CompletableDeferred<Unit>()
}
