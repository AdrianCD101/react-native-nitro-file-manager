package com.margelo.nitro.nitrofilemanager

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build

/** Main-owned presentation with worker-safe readiness settlement. A successful selection
 * settles early, while the original host's focus/lifecycle retains the gate and resource.
 * Prepared shares await a retention record and close their store; open retains its source backend. */
internal class SharingSession<Resource : Any>(
  private val operation: HybridSharingOperation,
  private val resource: Resource,
  private val releaseResource: (Resource) -> Unit = {},
) {
  private val stateLock = Any()
  private var callback: PendingIntent? = null
  private var outcome: ShareResult? = null
  private var retentionSaved = false
  private var error: Throwable? = null
  private var released = false
  private var resourceReleaseScheduled = false
  private var resourceReleased = false
  private var settlementDelivered = false
  private var sessionForgotten = false
  private var opensSession = false

  /** [record] describes a share's staged attachments; an open request derives its own from [intent]. */
  fun present(intent: Intent, record: SharePresentation? = null): Long {
    try {
      val activity = SharingPresentationHost.require()
      val owner = SharingResultFragment.forActivity(activity)
      if (owner.awaitingResult) throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "A share sheet is already open")
      if (nextCode > 0xFFFE) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Share request IDs are exhausted; restart the app")
      val code = nextCode++
      val isShare = intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE
      // Test seam: a scripted share starts its component directly, with no chooser and no selection broadcast.
      val scripted = if (isShare) SharingFaultSeams.consumeScriptedTarget() else null
      val launch: Intent
      if (scripted != null) {
        val component = ComponentName.unflattenFromString(scripted)
          ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Invalid scripted share target")
        launch = Intent(intent).setComponent(component)
      } else {
        val notification = Intent(activity, SharingReceiver::class.java)
          .setAction(SharingReceiver.ACTION)
          .setData(Uri.parse("nfm-sharing://selection/${operation.token}"))
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
        val callback = PendingIntent.getBroadcast(activity, code, notification, flags)
        synchronized(stateLock) { this.callback = callback }
        val chooser = Intent.createChooser(intent, null, callback.intentSender)
        // Explicitly carry all items on the outer intent as well as EXTRA_STREAM.
        chooser.clipData = intent.clipData
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        launch = chooser
      }
      operation.commitPresentation()
      synchronized(sessions) { sessions[operation.token] = this }
      val date = System.currentTimeMillis()
      if (isShare) {
        SharingFaultSeams.shareWillPresent(record ?: SharingPresentationRecord.share(intent, emptyList(), emptyList(), null, null))
        if (SharingFaultSeams.consumePresentationDecline()) {
          throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The system declined to present sharing (SharingTestHooks)")
        }
      } else if (intent.action == Intent.ACTION_VIEW) {
        synchronized(stateLock) { opensSession = true }
        SharingFaultSeams.openInSessionStarted()
        SharingFaultSeams.openInWillPresent(SharingPresentationRecord.open(intent))
      }
      owner.present(launch, code, operation.token)
      if (scripted != null) complete(ShareResult(ShareOutcome.HANDED_OFF, scripted))
      return date
    } catch (error: Throwable) {
      val failure = if (error is ActivityNotFoundException && intent.action == Intent.ACTION_VIEW) {
        FileSystemException(FileSystemErrorCode.NO_HANDLER, "No installed app can open this file", error)
      } else error
      val pending = synchronized(stateLock) { callback.also { callback = null } }
      runCatching { pending?.cancel() }.exceptionOrNull()?.let(failure::addSuppressed)
      runCatching(::forget).exceptionOrNull()?.let(failure::addSuppressed)
      runCatching { FileSystemPresentationGate.release(operation) }.exceptionOrNull()?.let(failure::addSuppressed)
      operation.finish(null, failure)
      throw failure
    }
  }

  /** The retention write runs on the worker; settle only after taking a state snapshot. */
  fun saved(failure: Throwable?) {
    synchronized(stateLock) {
      retentionSaved = true
      if (failure != null) error = failure
    }
    settle()
  }

  /** Only the selection broadcast reports a handoff; a chooser activity result carries no outcome. */
  private fun complete(result: ShareResult) {
    synchronized(stateLock) {
      if (outcome == null) outcome = result
    }
    settle()
  }

  private fun release(failure: Throwable? = null) {
    synchronized(stateLock) {
      released = true
      if (outcome == null) outcome = ShareResult(ShareOutcome.DISMISSED, null)
      if (failure != null) error = failure
    }
    // The fragment calls release on main. Keep the gate call outside the state lock.
    FileSystemPresentationGate.release(operation)
    settle()
  }

  /** Snapshot state under lock, then finish promises and release native resources after unlocking. */
  private fun settle() {
    var shouldFinish = false
    var result: ShareResult? = null
    var failure: Throwable? = null
    var shouldReleaseResource = false
    var pending: PendingIntent? = null
    var shouldForget = false
    var endOpenSession = false
    synchronized(stateLock) {
      if (!settlementDelivered && retentionSaved && (outcome != null || error != null)) {
        settlementDelivered = true
        shouldFinish = true
        result = outcome
        failure = error
      }
      if (released && retentionSaved && !resourceReleaseScheduled) {
        resourceReleaseScheduled = true
        shouldReleaseResource = true
        pending = callback
        callback = null
        val forgotten = markForgottenLocked()
        shouldForget = forgotten.first
        endOpenSession = forgotten.second
      }
    }

    try {
      if (shouldFinish) operation.finish(result, failure)
    } finally {
      if (shouldReleaseResource) {
        try {
          pending?.cancel()
        } finally {
          try {
            if (shouldForget) forgetRoutingEntry(endOpenSession)
          } finally {
            releaseResourceNow()
          }
        }
      }
    }
  }

  private fun releaseResourceNow() {
    val shouldRelease = synchronized(stateLock) {
      if (resourceReleased) false else {
        resourceReleased = true
        true
      }
    }
    if (shouldRelease) releaseResource(resource)
  }

  /** Mark this session forgotten once. Caller holds [stateLock]. */
  private fun markForgottenLocked(): Pair<Boolean, Boolean> {
    if (sessionForgotten) return false to false
    sessionForgotten = true
    val endOpenSession = opensSession
    opensSession = false
    return true to endOpenSession
  }

  private fun forgetRoutingEntry(endOpenSession: Boolean) {
    synchronized(sessions) {
      if (sessions[operation.token] === this) sessions.remove(operation.token)
    }
    if (endOpenSession) SharingFaultSeams.openInSessionEnded()
  }

  /** Drops the routing entry and, for an open session, its test-seam gauges, exactly once. */
  private fun forget() {
    val forgotten = synchronized(stateLock) { markForgottenLocked() }
    if (forgotten.first) forgetRoutingEntry(forgotten.second)
  }

  companion object {
    private var nextCode = 0x5348
    private val sessions = mutableMapOf<String, SharingSession<*>>()
    private fun session(token: String): SharingSession<*>? = synchronized(sessions) { sessions[token] }
    fun selected(token: String, activity: String?) { session(token)?.complete(ShareResult(ShareOutcome.HANDED_OFF, activity)) }
    fun returned(token: String) { session(token)?.release() }
    fun destroyed(token: String) {
      session(token)?.release(FileSystemException(FileSystemErrorCode.CANCELLED, "The sharing Activity was destroyed"))
    }
  }
}
