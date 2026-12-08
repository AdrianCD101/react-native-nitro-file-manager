package com.margelo.nitro.nitrofilemanager

import android.system.ErrnoException
import android.system.OsConstants

/** Test-only, process-wide one-shot faults for share preparation, cleanup and the
 * retention sweep, plus cleanup and share-presentation counters. Faults are inert until armed.
 * Workers consume arms, main counts presentation attempts, and JS arms and reads.
 * The lock guards only these values and is never held over IO or presentation. */
internal object SharingFaultSeams {
  private val lock = Any()
  private var copyIndex: Int? = null
  private var estimateExcess = 0.0
  private var cleanupArmed = false
  private var sweepArmed = false
  private var attempts = 0
  private var failures = 0
  private var presentationAttempts = 0
  private var openAttempts = 0
  private var recorded: SharePresentation? = null
  // Off until the test hooks turn it on, so an app without them keeps nothing it shares.
  private var recording = false
  private var declineArmed = false
  private var scriptedTarget: String? = null
  // Gauges of live native state. `reset()` never zeroes them: a leak must stay visible.
  private var operations = 0
  private var openSessions = 0
  private var openLeases = 0

  val copyFailureArmed: Boolean get() = synchronized(lock) { copyIndex != null }
  val cleanupFailureArmed: Boolean get() = synchronized(lock) { cleanupArmed }
  val sweepFailureArmed: Boolean get() = synchronized(lock) { sweepArmed }
  val cleanupAttempts: Int get() = synchronized(lock) { attempts }
  val cleanupFailures: Int get() = synchronized(lock) { failures }
  val sharePresentationAttempts: Int get() = synchronized(lock) { presentationAttempts }
  val openInPresentationAttempts: Int get() = synchronized(lock) { openAttempts }
  val lastPresentation: SharePresentation? get() = synchronized(lock) { recorded }

  /** Whether presentations are kept for [lastPresentation]. Turning it off drops the one kept. */
  var recordsPresentations: Boolean
    get() = synchronized(lock) { recording }
    set(value) {
      synchronized(lock) {
        recording = value
        if (!value) recorded = null
      }
    }
  val presentationDeclineArmed: Boolean get() = synchronized(lock) { declineArmed }
  val shareTargetScripted: Boolean get() = synchronized(lock) { scriptedTarget != null }
  val liveOperations: Int get() = synchronized(lock) { operations }
  val openInSessionsLive: Int get() = synchronized(lock) { openSessions }
  val openInAccessLeases: Int get() = synchronized(lock) { openLeases }

  /** Main-only, immediately before asking the system to present a share chooser. */
  fun shareWillPresent(presentation: SharePresentation) {
    synchronized(lock) {
      presentationAttempts += 1
      if (recording) recorded = presentation
    }
  }

  fun armPresentationDecline() = synchronized(lock) { declineArmed = true }
  fun armScriptedTarget(component: String) = synchronized(lock) { scriptedTarget = component }

  /** Main-only, right after [shareWillPresent]. True once per arm: present nothing. */
  fun consumePresentationDecline(): Boolean = synchronized(lock) {
    val armed = declineArmed
    declineArmed = false
    armed
  }

  /** Main-only. The flattened component the next share starts directly, once per arm. */
  fun consumeScriptedTarget(): String? = synchronized(lock) {
    val target = scriptedTarget
    scriptedTarget = null
    target
  }

  /** Main-only, immediately before asking the system to start the viewer chooser. */
  fun openInWillPresent(presentation: SharePresentation) {
    synchronized(lock) {
      openAttempts += 1
      if (recording) recorded = presentation
    }
  }

  fun operationBecameLive() = synchronized(lock) { operations += 1 }
  fun operationEnded() = synchronized(lock) { operations -= 1 }
  fun openInSessionStarted() = synchronized(lock) { openSessions += 1; openLeases += 1 }
  fun openInSessionEnded() = synchronized(lock) { openSessions -= 1; openLeases -= 1 }

  fun armCopyFailure(index: Int) = synchronized(lock) { copyIndex = index }
  fun armEstimateExcess(bytes: Double) = synchronized(lock) { estimateExcess = bytes }

  /** Worker-only, where a share makes its byte estimate. The armed excess, once, or 0. */
  fun consumeEstimateExcess(): Double = synchronized(lock) {
    val excess = estimateExcess
    estimateExcess = 0.0
    excess
  }
  fun armCleanupFailure() = synchronized(lock) { cleanupArmed = true }
  fun armSweepFailure() = synchronized(lock) { sweepArmed = true }

  /** Worker-only, after an attachment's destination is created and before its first write. */
  fun attachmentWillWrite(index: Int) {
    val fire = synchronized(lock) {
      if (copyIndex != index) return
      copyIndex = null
      true
    }
    // Disk-full shaped, through the errno mapping a real write failure takes.
    if (fire) throw FileSystemException.errno("Injected share copy failure (SharingTestHooks) at attachment $index",
      ErrnoException("write", OsConstants.ENOSPC))
  }

  /** Worker-only. Runs one batch cleanup, counting it and its failure, injected or real. */
  fun cleanup(work: () -> Unit) {
    val inject = synchronized(lock) {
      attempts += 1
      if (!cleanupArmed) return@synchronized false
      cleanupArmed = false
      failures += 1
      true
    }
    if (inject) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Injected share cleanup failure (SharingTestHooks)")
    try {
      work()
    } catch (error: Throwable) {
      synchronized(lock) { failures += 1 }
      throw error
    }
  }

  /** Worker-only, before a retention sweep inspects any batch. */
  fun sweepWillStart() {
    val fire = synchronized(lock) {
      if (!sweepArmed) return
      sweepArmed = false
      true
    }
    if (fire) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Injected share-cache sweep failure (SharingTestHooks)")
  }

  fun reset() {
    synchronized(lock) {
      copyIndex = null
      estimateExcess = 0.0
      cleanupArmed = false
      sweepArmed = false
      attempts = 0
      failures = 0
      presentationAttempts = 0
      openAttempts = 0
      recorded = null
      declineArmed = false
      scriptedTarget = null
    }
  }
}
