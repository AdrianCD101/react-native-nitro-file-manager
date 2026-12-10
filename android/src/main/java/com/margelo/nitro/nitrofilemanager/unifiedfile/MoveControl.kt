package com.margelo.nitro.nitrofilemanager.unifiedfile

import com.margelo.nitro.nitrofilemanager.MoveHoldStage

class MoveControl(
  /** The last stop check before a rename; throws `cancelled` after a stop. */
  val beforeRename: () -> Unit,
  /** Commits before the first change, as clearing an old tree; throws `cancelled` after a stop. */
  val commitRename: () -> Unit,
  /** Commits a rename that has already happened; a stop that arrived while it ran is too late. */
  val commitCompletedRename: () -> Unit,
  /** Ends with the commit; the caller then removes its source. */
  val copy: () -> Unit,
  /** Optional test pause for a local move request. */
  val pauseAt: ((MoveHoldStage) -> Unit)? = null,
)
