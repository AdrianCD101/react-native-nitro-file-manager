package com.margelo.nitro.nitrofilemanager

import android.content.Intent
import kotlinx.coroutines.CompletableDeferred

/** Only an outstanding chooser holds its lifecycle owner strongly. */
internal class PickerActivityRequest(val code: Int, val owner: PickerResultFragment, val operation: HybridPickerOperation) {
  val result = CompletableDeferred<Intent?>()
}
