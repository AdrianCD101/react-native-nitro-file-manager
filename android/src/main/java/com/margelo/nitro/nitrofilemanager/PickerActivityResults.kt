package com.margelo.nitro.nitrofilemanager

import android.app.Activity
import android.content.Intent
import com.margelo.nitro.NitroModules
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext

/** Main-owned routing, bound to the actual Activity's retained result Fragment.
 * Unlike a React-context listener, this survives a React reload AND Activity recreation. */
internal object PickerActivityResults {
  private var pending: PickerActivityRequest? = null
  // Never reuse an ID in this process: duplicate/late results cannot become new picks.
  private var nextCode = 0x4E46

  /** [scripted] is the test seam a scripted selection comes from; media picks have their own. */
  suspend fun launch(
    intent: Intent,
    operation: HybridPickerOperation,
    scripted: () -> Intent? = PickerTestSeams::takeScriptedResult,
  ): Intent? {
    scripted()?.let { scripted ->
      PickerTestSeams.presentationStarted(intent)
      operation.requireRunning()
      holdScriptedDismissal()
      // An empty scripted selection represents dismissal, like RESULT_CANCELED.
      return scripted.takeIf { it.data != null || it.clipData != null }
    }
    val request = withContext(Dispatchers.Main.immediate) {
      operation.requireRunning()
      if (pending != null) throw alreadyOpen()
      if (nextCode > 0xFFFE) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Picker request IDs are exhausted; restart the app")
      // Before the shared gate, so this refusal holds nothing that it must release.
      SystemScreenForeground.require()
      val activity = NitroModules.applicationContext?.currentActivity
        ?: throw FileSystemException(FileSystemErrorCode.UNKNOWN, "No Activity is available to present the picker")
      val owner = PickerResultFragment.forActivity(activity)
      if (owner.awaitingResult) throw alreadyOpen()
      val request = PickerActivityRequest(nextCode++, owner, operation)
      FileSystemPresentationGate.acquire(request)
      pending = request
      PickerTestSeams.presentationStarted(intent)
      try {
        if (PickerTestSeams.consumePresentationDecline()) {
          // Test seam: behave as if the system refused, without starting a chooser.
          throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The system declined to present the picker")
        }
        owner.present(intent, request.code)
      } catch (error: Throwable) {
        pending = null
        FileSystemPresentationGate.release(request)
        throw FileSystemException.convert(error)
      }
      return@withContext request
    }
    val result = request.result.await()
    // Test seam: the chooser has answered; the request waits for the release.
    PickerHoldSeams.pass(PickHoldStage.DISMISSAL)
    return result
  }

  /** Test seam: with a `dismissal` hold armed, a scripted selection stands in for a chooser
   * that is still on screen. It keeps the shared presentation gate until the hold is
   * released, then frees the gate before the selection is used. */
  private suspend fun holdScriptedDismissal() {
    if (!PickerHoldSeams.isArmed(PickHoldStage.DISMISSAL)) return
    val token = Any()
    withContext(Dispatchers.Main.immediate) { FileSystemPresentationGate.acquire(token) }
    try {
      PickerHoldSeams.pass(PickHoldStage.DISMISSAL)
    } finally {
      withContext(Dispatchers.Main.immediate + NonCancellable) { FileSystemPresentationGate.release(token) }
    }
  }

  fun result(owner: PickerResultFragment, requestCode: Int, resultCode: Int, data: Intent?) {
    val request = pending?.takeIf { it.owner === owner && it.code == requestCode } ?: return
    pending = null
    FileSystemPresentationGate.release(request)
    request.result.complete(if (resultCode == Activity.RESULT_OK) data else null)
  }

  fun destroyed(owner: PickerResultFragment) {
    val request = pending?.takeIf { it.owner === owner } ?: return
    pending = null
    FileSystemPresentationGate.release(request)
    request.result.completeExceptionally(FileSystemException(FileSystemErrorCode.CANCELLED, "The picker Activity was destroyed"))
  }

  private fun alreadyOpen() = FileSystemException(FileSystemErrorCode.BUSY, "A picker is already open")
}
