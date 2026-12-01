import Foundation
import NitroModules

/// The single terminal arbiter shared by the caller, UI delegate and import worker.
/// Cancellation never queues behind provider work. Only the bounded local cache
/// rename is inside the terminal lock, so publication and success are indivisible.
final class HybridPickerOperation: HybridPickerOperationSpec, @unchecked Sendable {
  private let lock = NSLock()
  private weak var runtime: PickerRuntimeLifetime?
  private var state: PickerOperationState = .ready
  private var bound = false
  private var reject: ((FileSystemError) -> Void)?
  private var dismiss: (() -> Void)?
  private var cancellationHandlers: [UUID: () -> Void] = [:]
  /// Set once an import owns staging: a cancellation is then reported after its cleanup.
  private var cleanupOwned = false
  /// A cancellation accepted while `cleanupOwned`; the import reports it after cleanup.
  private var cancellationDeferred = false

  var memorySize: Int { 1024 }

  init(runtime: PickerRuntimeLifetime) {
    self.runtime = runtime
    super.init()
  }

  func belongs(to owner: PickerRuntimeLifetime) -> Bool { runtime === owner }

  func bind(reject: @escaping (FileSystemError) -> Void) throws -> Bool {
    let ownerAlive = runtime?.isActive == true
    lock.lock()
    guard !bound else {
      lock.unlock()
      throw FileSystemError(.invalidArgument, "A picker operation can only be used once")
    }
    bound = true
    if state == .cancelled || !ownerAlive {
      state = .cancelled
      lock.unlock()
      runtime?.untrack(self)
      reject(FileSystemError(.cancelled, "The picker was cancelled"))
      return false
    }
    state = .running
    self.reject = reject
    lock.unlock()
    return true
  }

  func onDismiss(_ dismiss: @escaping () -> Void) {
    lock.lock()
    let cancelled = state == .cancelled
    if state == .running { self.dismiss = dismiss }
    lock.unlock()
    if cancelled { dismiss() }
  }

  /// Throws `cancelled` once the operation has ended or its runtime is gone.
  func requireRunning() throws {
    let ownerAlive = runtime?.isActive == true
    lock.lock()
    let running = state == .running
    lock.unlock()
    guard running && ownerAlive else { throw FileSystemError(.cancelled, "The picker was cancelled") }
  }

  /// Registers a native cancellation action for work that is already running.
  /// The registration closes the race where cancellation lands just before the
  /// worker installs its provider-specific handle.
  @discardableResult
  func onCancellation(_ handler: @escaping () -> Void) -> () -> Void {
    let id = UUID()
    lock.lock()
    guard state == .running else {
      lock.unlock()
      handler()
      return {}
    }
    cancellationHandlers[id] = handler
    lock.unlock()
    return { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.cancellationHandlers.removeValue(forKey: id)
      self.lock.unlock()
    }
  }

  /// Called by an import before it creates staging. From then on a cancellation is
  /// reported only after that staging is removed (ADR 0021).
  func ownCleanup() {
    lock.lock(); defer { lock.unlock() }
    if state == .running { cleanupOwned = true }
  }

  func cancel() throws {
    lock.lock()
    guard state == .ready || state == .running else { lock.unlock(); return }
    state = .cancelled
    // With cleanup owned, the import reports this once its staging is removed (ADR 0021).
    cancellationDeferred = cleanupOwned
    let reject = cleanupOwned ? nil : self.reject
    let dismiss = dismiss
    let cancellationHandlers = Array(self.cancellationHandlers.values)
    if !cleanupOwned { self.reject = nil }
    self.dismiss = nil
    self.cancellationHandlers.removeAll()
    lock.unlock()
    runtime?.untrack(self)
    cancellationHandlers.forEach { $0() }
    reject?(FileSystemError(.cancelled, "The picker was cancelled"))
    dismiss?()
  }

  /// `publish` may only perform a prepared, same-volume POSIX rename. No provider
  /// I/O, object construction, callbacks or Promise delivery under this lock.
  func commit(publish: () throws -> Void = {}) throws -> Bool {
    guard let runtime else { try cancel(); return false }
    var rejection: ((FileSystemError) -> Void)?
    var dismissal: (() -> Void)?
    var failure: Error?
    let committed = runtime.commitIfActive {
      lock.lock()
      guard state == .running else { lock.unlock(); return false }
      do { try publish() } catch { failure = error }
      state = .finished
      rejection = reject
      dismissal = dismiss
      reject = nil
      dismiss = nil
      cancellationHandlers.removeAll()
      lock.unlock()
      return failure == nil
    }
    runtime.untrack(self)
    withExtendedLifetime(dismissal) {}
    if let failure {
      rejection?(FileSystemError.convert(failure))
      throw failure
    }
    if !committed { try cancel() }
    withExtendedLifetime(rejection) {}
    return committed
  }

  func fail(_ error: Error) { decideFailure(error)?() }

  /// Makes a failure terminal without reporting it, so a later abort cannot replace it.
  /// Returns the report to run once request-owned cleanup has finished (ADR 0021), or nil
  /// when the operation had already ended. A cancellation accepted while cleanup was owned
  /// is reported here, as `cancelled`.
  func decideFailure(_ error: Error) -> (() -> Void)? {
    let converted = FileSystemError.convert(error)
    lock.lock()
    let failure: FileSystemError
    if state == .cancelled, cancellationDeferred {
      cancellationDeferred = false
      failure = FileSystemError(.cancelled, "The picker was cancelled")
    } else if state == .running {
      state = .finished
      failure = converted
    } else {
      lock.unlock()
      return nil
    }
    let reject = self.reject
    let dismiss = self.dismiss
    self.reject = nil
    self.dismiss = nil
    cancellationHandlers.removeAll()
    lock.unlock()
    runtime?.untrack(self)
    return {
      reject?(failure)
      withExtendedLifetime(dismiss) {}
    }
  }
}
