package com.margelo.nitro.nitrofilemanager

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.system.ErrnoException
import android.system.OsConstants
import java.util.concurrent.atomic.AtomicInteger

/** Process-wide test seams read by the picker at its chooser, grant, and import-write
 * boundaries. Everything is one-shot and inert until armed by [HybridPickerTestHooks].
 * The lock guards armed values and grant counter epochs; the other counters are atomic and
 * never block IO. */
internal object PickerTestSeams {
  private val lock = Any()
  private var scriptedResult: Intent? = null
  private var scriptedMediaResult: Intent? = null
  private var failingSink = 0
  private var failGalleryRevealArmed = false
  private var cleanupArmed = false
  private var commitArmed = false
  private var interruptionArmed = false
  private var declineArmed = false
  private var cleanupAttempts = 0
  private var cleanupFailures = 0
  /** Counter epoch for the current Harness reset. Release events keep their acquisition epoch. */
  private var grantCounterEpoch = 0L
  /** The epoch in which each library-owned persisted grant was taken. */
  private val grantAcquisitionEpochs = mutableMapOf<String, Long>()
  val grantsAcquired = AtomicInteger(0)
  val grantsReleased = AtomicInteger(0)
  val sinksOpened = AtomicInteger(0)
  val requestsStarted = AtomicInteger(0)
  val presentationsStarted = AtomicInteger(0)
  @Volatile var lastInitialDirectoryUri: String? = null
    private set

  /** Record the hint from the actual chooser Intent, including scripted presentations. */
  @Suppress("DEPRECATION")
  fun presentationStarted(intent: Intent) {
    lastInitialDirectoryUri = intent.getParcelableExtra<Uri>(DocumentsContract.EXTRA_INITIAL_URI)?.toString()
    presentationsStarted.incrementAndGet()
  }

  fun scriptResult(uris: List<Uri>, flags: Int) {
    val intent = selectionIntent(uris, flags)
    synchronized(lock) { scriptedResult = intent }
  }

  /** The Intent a scripted pick delivers instead of presenting, or null to present normally. */
  fun takeScriptedResult(): Intent? = synchronized(lock) { scriptedResult.also { scriptedResult = null } }

  /** A photo picker result for the next media pick; document picks never consume it. */
  fun scriptMediaResult(uris: List<Uri>) {
    val intent = selectionIntent(uris, 0)
    synchronized(lock) { scriptedMediaResult = intent }
  }

  fun takeScriptedMediaResult(): Intent? = synchronized(lock) { scriptedMediaResult.also { scriptedMediaResult = null } }

  private fun selectionIntent(uris: List<Uri>, flags: Int): Intent {
    val intent = Intent()
    intent.flags = flags
    if (uris.isNotEmpty()) {
      intent.data = uris.first()
      val clip = ClipData.newRawUri(null, uris.first())
      for (uri in uris.drop(1)) clip.addItem(ClipData.Item(uri))
      intent.clipData = clip
    }
    return intent
  }

  fun failWrite(sinkOrdinal: Int) { synchronized(lock) { failingSink = sinkOrdinal } }

  /** Called once per destination file the import opens; returns its 1-based ordinal. */
  fun sinkOpened(): Int = sinksOpened.incrementAndGet()

  /** Throws ENOSPC for the armed sink exactly once. */
  fun beforeWrite(sinkOrdinal: Int) {
    val armed = synchronized(lock) {
      if (failingSink != sinkOrdinal) return
      failingSink = 0
      true
    }
    if (armed) throw ErrnoException("write", OsConstants.ENOSPC)
  }

  fun failNextGalleryReveal() { synchronized(lock) { failGalleryRevealArmed = true } }

  fun galleryRevealFailureArmed(): Boolean = synchronized(lock) { failGalleryRevealArmed }

  /** Consumes the armed gallery-reveal failure, if any, exactly once. */
  fun consumeGalleryRevealFailure(): Boolean = synchronized(lock) {
    if (!failGalleryRevealArmed) return false
    failGalleryRevealArmed = false
    true
  }

  val importCleanupFailureArmed: Boolean get() = synchronized(lock) { cleanupArmed }
  val registryCommitFailureArmed: Boolean get() = synchronized(lock) { commitArmed }
  val registryWriteInterruptionArmed: Boolean get() = synchronized(lock) { interruptionArmed }
  val presentationDeclineArmed: Boolean get() = synchronized(lock) { declineArmed }
  val importCleanupAttemptCount: Int get() = synchronized(lock) { cleanupAttempts }
  val importCleanupFailureCount: Int get() = synchronized(lock) { cleanupFailures }

  fun armImportCleanupFailure() = synchronized(lock) { cleanupArmed = true }
  fun armRegistryCommitFailure() = synchronized(lock) { commitArmed = true }
  fun armRegistryWriteInterruption() = synchronized(lock) { interruptionArmed = true }
  fun armPresentationDecline() = synchronized(lock) { declineArmed = true }

  /** Main, where the chooser would be started. Returns whether the armed decline fires here,
   * consuming it. */
  fun consumePresentationDecline(): Boolean = synchronized(lock) {
    if (!declineArmed) return false
    declineArmed = false
    true
  }

  /** Worker-only. Runs one request-owned staging removal, counting it and its failure,
   * injected or real. An injected failure leaves the staging on disk. [work] reports its
   * own failure by throwing. */
  fun cleanup(work: () -> Unit) {
    val inject = synchronized(lock) {
      cleanupAttempts += 1
      if (!cleanupArmed) return@synchronized false
      cleanupArmed = false
      cleanupFailures += 1
      true
    }
    if (inject) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Injected picker import cleanup failure (PickerTestHooks)")
    try {
      work()
    } catch (error: Throwable) {
      synchronized(lock) { cleanupFailures += 1 }
      throw error
    }
  }

  /** Record a persistable grant acquisition in the current test counter epoch. */
  fun grantAcquired(key: String) {
    synchronized(lock) {
      grantAcquisitionEpochs[key] = grantCounterEpoch
      grantsAcquired.incrementAndGet()
    }
  }

  /** Count a release only when its grant was acquired in the current test counter epoch. */
  fun grantReleased(key: String) {
    synchronized(lock) {
      if (grantAcquisitionEpochs.remove(key) == grantCounterEpoch) {
        grantsReleased.incrementAndGet()
      }
    }
  }

  /** Registry IO owner, before a commit writes anything. */
  fun registryCommitWillStart() {
    val fire = synchronized(lock) {
      if (!commitArmed) return
      commitArmed = false
      true
    }
    if (fire) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Injected picker registry commit failure (PickerTestHooks)")
  }

  /** Registry IO owner, after the pending generation is durable and before its rename.
   * Throws once when armed, leaving the pending file behind as a crash would. */
  fun registryWriteWillRename() {
    val fire = synchronized(lock) {
      if (!interruptionArmed) return
      interruptionArmed = false
      true
    }
    if (fire) throw FileSystemException(FileSystemErrorCode.IO_ERROR, "Injected picker registry write interruption (PickerTestHooks)")
  }

  fun reset() {
    synchronized(lock) {
      grantCounterEpoch++
      scriptedResult = null
      scriptedMediaResult = null
      failingSink = 0
      failGalleryRevealArmed = false
      cleanupArmed = false
      commitArmed = false
      interruptionArmed = false
      declineArmed = false
      cleanupAttempts = 0
      cleanupFailures = 0
      grantsAcquired.set(0)
      grantsReleased.set(0)
    }
    sinksOpened.set(0)
    requestsStarted.set(0)
    presentationsStarted.set(0)
    lastInitialDirectoryUri = null
  }
}
