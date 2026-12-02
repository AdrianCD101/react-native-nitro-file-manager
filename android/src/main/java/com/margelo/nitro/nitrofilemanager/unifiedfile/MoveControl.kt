package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.MoveHoldStage

/** Request callbacks and options for one move, independent of Nitro. */
class MoveControl(
  /** Checks for a stop right before a rename that commits once it is done. Throws `cancelled` after a stop. */
  val beforeRename: () -> Unit,
  /** Commits a rename before its first change, such as clearing an old tree. Throws `cancelled` after a stop. */
  val commitRename: () -> Unit,
  /** Commits a rename that has already happened; a stop that arrived while it ran is too late. */
  val commitCompletedRename: () -> Unit,
  /** A move that cannot rename copies through this, which ends with its commit, then removes its source. */
  val copy: () -> Unit,
  /** Optional test pause for a local move request. */
  val pauseAt: ((MoveHoldStage) -> Unit)? = null,
  /**
   * The destination was taken as missing (ADR 0034). A local move makes it with an exclusive
   * `mkdir` and renames onto that, because a rename replaces an empty folder that another writer
   * made after the check.
   */
  val reservesDestination: Boolean = false,
)
