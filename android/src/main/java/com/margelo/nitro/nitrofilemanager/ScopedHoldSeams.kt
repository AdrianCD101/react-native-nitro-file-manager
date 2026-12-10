package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.AccessLeasedFile
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/**
 * URI-targeted holds [HybridPickerTestHooks] arms, each independent of the others and of the
 * snapshot-read and pick holds. Every `content://` backend is an [AccessLeasedFile].
 */
internal object ScopedHoldSeams {
  /** `Directory.list()`, keyed by the listed directory's URI. */
  val directoryList = ScopedHoldSeam<Boolean>("directory list")

  /** File and Directory `copy`, `move` and `rename`, keyed by the source entry's URI. */
  val relocation = ScopedHoldSeam<RelocationHoldAccess>("relocation")

  /**
   * Keyed by the grant record's persisted root URI. Its durable record lets a process killed while
   * parked be inspected.
   */
  val grantRelease = ScopedHoldSeam<String>("grant release", PickerHoldRecords::recordGrantRelease, PickerHoldRecords::clearGrantRelease)

  /** After the directory backend is captured, before enumeration. */
  suspend fun passList(directory: UnifiedFile) {
    directoryList.pass(directory) { directory is AccessLeasedFile }
  }

  /** After both sides are captured and resolved, before any relocation I/O. */
  suspend fun passRelocation(source: UnifiedFile, destination: UnifiedFile) {
    relocation.pass(source) { RelocationHoldAccess(source is AccessLeasedFile, destination is AccessLeasedFile) }
  }

  /** Before the pass checks for live holders and before any grant is released. */
  suspend fun passGrantRelease(grantKey: String) {
    grantRelease.pass(grantKey) { grantKey }
  }
}
