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

  /// Nil unless the caller listens, so nothing probes the size otherwise.
  var onOpen: ((Int) -> Void)? {
    progress.map { reporter in { reporter.start(total: $0) } }
  }

  /// Walks only when the caller listens; the walk checks for a stop but never parks the hold.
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

  /// Parks even an empty copy before its point of no return; a move's second commit does nothing.
  func commit() throws {
    guard !committed else { return }
    try afterStep()
    try operation.commit()
    committed = true
  }

  /// Commits before the rename's first change; no progress, and the hold stays for a copy phase.
  func commitRename() throws {
    try operation.commit()
    renamed()
  }

  /// Commits even if a stop arrived during the rename; call `beforeStep()` right before it.
  func commitCompletedRename() {
    operation.commitCompleted()
    renamed()
  }

  private func renamed() {
    committed = true
    progress = nil
  }

  /// The final progress update is saved for JS to deliver before the promise resolves.
  func complete() throws {
    if !committed { try commit() }
    if let progress { operation.recordFinalProgress(progress.finish()) }
  }

  func finish() { hold?.release() }
}
