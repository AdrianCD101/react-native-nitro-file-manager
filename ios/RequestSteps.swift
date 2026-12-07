/// One worker owns its step checks and consumes the optional test barrier once.
final class RequestSteps {
  private let operation: HybridRequestOperation
  /// Present only when the caller passed `onProgress`, until a move turns out to be one rename.
  private var progress: ByteProgressReporter?
  private var committed = false
  private var hold = FirstStepHoldSeam.request.takeHold()

  init(operation: HybridRequestOperation, progress: ByteProgressReporter? = nil) {
    self.operation = operation
    self.progress = progress
  }

  func beforeStep() throws { try operation.requireActive() }

  /// Gets the opened source's size, and only when the caller listens, so nothing probes otherwise.
  var onOpen: ((Int) -> Void)? {
    progress.map { reporter in { reporter.start(total: $0) } }
  }

  /// Runs a folder copy's size walk only when the caller listens, and makes its total the
  /// progress total. The walk should check for a stop but not park the hold, which belongs to
  /// the first chunk.
  func measureTree(_ walk: () throws -> Int) rethrows {
    guard let progress else { return }
    progress.start(total: try walk())
  }

  /// Reports the chunk before the step check, so the first chunk's update precedes the hold.
  func afterChunk(bytes: Int) throws {
    progress?.advance(by: bytes)
    try afterStep()
  }

  func afterStep() throws {
    let current = hold
    hold = nil
    try current?.park()
    try operation.requireActive()
  }

  /// Parks even an empty copy before crossing its point of no return. A move commits again after
  /// its copy phase, which already committed before an overwrite swap; that second call does nothing.
  func commit() throws {
    guard !committed else { return }
    try afterStep()
    try operation.commit()
    committed = true
  }

  /// A move that is one rename commits before its first change, such as clearing an old tree.
  /// It reports no progress and leaves the hold unparked: the hold belongs to a copy phase.
  func commitRename() throws {
    try operation.commit()
    renamed()
  }

  /// A move that is one rename commits once the rename has happened, even if a stop arrived while
  /// it ran. Call `beforeStep()` right before starting the rename.
  func commitCompletedRename() {
    operation.commitCompleted()
    renamed()
  }

  private func renamed() {
    committed = true
    progress = nil
  }

  /// Ordinary requests commit at return; overwrites already committed before their swap.
  /// The final progress update is saved for JS to deliver before the public promise resolves.
  func complete() throws {
    if !committed { try commit() }
    if let progress { operation.recordFinalProgress(progress.finish()) }
  }

  func finish() { hold?.release() }
}
