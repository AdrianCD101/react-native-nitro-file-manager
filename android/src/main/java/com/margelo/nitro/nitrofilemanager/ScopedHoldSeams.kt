package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * The process-wide URI-targeted holds that [HybridPickerTestHooks] arms, and their pass points.
 * Each hold is independent of the others, of the snapshot-read hold and of the pick hold.
 * Every `content://` backend is an [AccessLeasedFile], so that is what "retains access" means.
 */
internal object ScopedHoldSeams {
  /** `Directory.list()`, keyed by the listed directory's URI. */
  val directoryList = ScopedHoldSeam<Boolean>("directory list")

  /** File and Directory `copy`, `move` and `rename`, keyed by the source entry's URI. */
  val relocation = ScopedHoldSeam<RelocationHoldAccess>("relocation")

  /** A grant-release pass, keyed by its grant record (the persisted root URI). It reports that
   * key and leaves a durable record, so a process killed while parked can be inspected. */
  val grantRelease = ScopedHoldSeam<String>("grant release", PickerHoldRecords::recordGrantRelease, PickerHoldRecords::clearGrantRelease)

  /** The list hold point: after the directory backend is captured, before enumeration. */
  suspend fun passList(directory: UnifiedFile) {
    directoryList.pass(directory) { directory is AccessLeasedFile }
  }

  /** The relocation hold point: after both sides are captured and resolved, before any relocation I/O. */
  suspend fun passRelocation(source: UnifiedFile, destination: UnifiedFile) {
    relocation.pass(source) { RelocationHoldAccess(source is AccessLeasedFile, destination is AccessLeasedFile) }
  }

  /** The grant-release hold point: the record is an unreferenced release obligation, before the
   * pass checks for live holders and before any grant is released. */
  suspend fun passGrantRelease(grantKey: String) {
    grantRelease.pass(grantKey) { grantKey }
  }
}
