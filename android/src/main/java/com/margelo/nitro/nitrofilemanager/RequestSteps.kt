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
  /** Backends report the opened source's size only when the caller listens, so nothing probes otherwise. */
  val readControl = FileReadControl(
    operation::requireActive,
    operation.cancellationSignal,
    onOpen = progress?.let { reporter -> reporter::start },
  )

  /** For folder walks and listings: also parks the hold after the first listed entry. */
  val listingControl = FileReadControl(operation::requireActive, operation.cancellationSignal, ::afterStep)

  /**
   * Step checks and the cancellation signal only: no size report and no hold. A folder copy's
   * size walk must not park the hold, which belongs to the first chunk, and the files a tree
   * copy opens must not look up their sizes, since the walk already set the total.
   */
  val readControlWithoutSize = FileReadControl(operation::requireActive, operation.cancellationSignal)

  /** Callbacks for one copy pass, counting each written chunk toward progress. */
  fun copyControl(isDirectory: Boolean, didCreate: () -> Unit) =
    FileCopyControl(if (isDirectory) readControlWithoutSize else readControl, ::afterChunk, didCreate)

  /** Callbacks for rewriting bytes progress already counted: step checks only. */
  fun rewriteControl(didCreate: () -> Unit) =
    FileCopyControl(readControlWithoutSize, { _ -> afterStep() }, didCreate)

  /** Runs a folder copy's size walk only when the caller listens, and makes its total, or null, the progress total. */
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
   * Parks even an empty copy before crossing its point of no return. A move commits again after
   * its copy phase, which already committed before an overwrite swap; that second call does nothing.
   */
  fun commit() {
    if (committed) return
    afterStep()
    operation.commit()
    committed = true
  }

  /**
   * A move that is one rename commits before its first change, such as clearing an old tree. It
   * reports no progress and leaves the hold unparked: the hold belongs to a copy phase.
   */
  fun commitRename() {
    operation.commit()
    renamed()
  }

  /** A move that is one rename commits once the rename has happened, even if a stop arrived while it ran. */
  fun commitCompletedRename() {
    operation.commitCompleted()
    renamed()
  }

  private fun renamed() {
    committed = true
    progress = null
  }

  /**
   * Ordinary requests commit at return; overwrites commit before their swap. The final
   * progress update is saved for JS to deliver before the public promise resolves.
   */
  fun complete() {
    if (!committed) commit()
    progress?.let { operation.recordFinalProgress(it.finish()) }
  }

  override fun close() { hold?.release() }
}
