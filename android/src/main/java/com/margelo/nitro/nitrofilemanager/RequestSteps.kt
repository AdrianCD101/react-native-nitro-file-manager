package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.FileCopyControl
import com.margelo.nitro.nitrofilemanager.unifiedfile.FileReadControl

/** One worker owns its step checks and consumes the optional test barrier once. */
internal class RequestSteps(
  private val operation: HybridRequestOperation,
  /** Present only when the caller passed `onProgress`, until a move turns out to be one rename. */
  private var progress: ByteProgressReporter? = null,
) : AutoCloseable {
  private var committed = false
  private var hold = FirstStepHoldSeam.request.take()
  /** Reports the source's size only when the caller listens, so nothing probes otherwise. */
  val readControl = FileReadControl(
    operation::requireActive,
    operation.cancellationSignal,
    onOpen = progress?.let { reporter -> reporter::start },
  )

  /** For folder walks and listings: also parks the hold after the first listed entry. */
  val listingControl = FileReadControl(operation::requireActive, operation.cancellationSignal, ::afterStep)

  /**
   * No size report and no hold: a size walk must not park the first chunk's hold, and a tree copy
   * already has its total.
   */
  val readControlWithoutSize = FileReadControl(operation::requireActive, operation.cancellationSignal)

  fun copyControl(isDirectory: Boolean, didCreate: () -> Unit) =
    FileCopyControl(if (isDirectory) readControlWithoutSize else readControl, ::afterChunk, didCreate)

  /** For bytes progress already counted: step checks only. */
  fun rewriteControl(didCreate: () -> Unit) =
    FileCopyControl(readControlWithoutSize, { _ -> afterStep() }, didCreate)

  /** Walks only when the caller listens. */
  fun measureTree(walk: () -> Long?) {
    val reporter = progress ?: return
    reporter.start(walk())
  }

  /** Reports the chunk before the step check, so the first chunk's update precedes the hold. */
  fun afterChunk(bytes: Int) {
    progress?.advance(bytes)
    afterStep()
  }

  fun afterStep() {
    val current = hold
    hold = null
    current?.park()
    operation.requireActive()
  }

  /**
   * Parks even an empty copy before its point of no return. A move's second call, after its copy
   * phase, does nothing.
   */
  fun commit() {
    if (committed) return
    afterStep()
    operation.commit()
    committed = true
  }

  /** Commits before the first change, with no progress; the hold belongs to a copy phase. */
  fun commitRename() {
    operation.commit()
    renamed()
  }

  /** Commits once the rename happened, even if a stop arrived while it ran. */
  fun commitCompletedRename() {
    operation.commitCompleted()
    renamed()
  }

  private fun renamed() {
    committed = true
    progress = null
  }

  /** The final update is saved for JS to deliver before the public promise resolves. */
  fun complete() {
    if (!committed) commit()
    progress?.let { operation.recordFinalProgress(it.finish()) }
  }

  override fun close() { hold?.release() }
}
