import Foundation
import NitroModules

/// JS abort, the preparation worker and UIKit's main queue share this terminal
/// state. No I/O, UIKit calls or callbacks run under the small arbitration lock.
final class HybridSharingOperation: HybridSharingOperationSpec, @unchecked Sendable {
  let token = UUID()
  private weak var runtime: SharingRuntimeLifetime?
  private let lock = NSLock()
  private var state: SharingOperationState = .ready
  private var bound = false
  private var completion: ((Result<ShareResult, FileSystemError>) -> Void)?
  private var teardown: (() -> Void)?

  var memorySize: Int { 1024 }

  init(runtime: SharingRuntimeLifetime) {
    self.runtime = runtime
    super.init()
  }

  func belongs(to owner: SharingRuntimeLifetime) -> Bool { runtime === owner }

  func bind(_ completion: @escaping (Result<ShareResult, FileSystemError>) -> Void) throws -> Bool {
    lock.lock()
    guard !bound else {
      lock.unlock()
      throw FileSystemError(.invalidArgument, "A share operation can only be used once")
    }
    bound = true
    if state == .cancelled || runtime?.isActive != true {
      state = .cancelled
      lock.unlock()
      completion(.failure(FileSystemError(.cancelled, "Sharing preparation was cancelled")))
      return false
    }
    state = .preparing
    self.completion = completion
    lock.unlock()
    SharingFaultSeams.shared.operationBecameLive()
    return true
  }

  /// Throws `cancelled` unless the operation is still preparing. An ended runtime
  /// is abandoned first, closing the gap before its teardown task reaches us.
  func requireRunning() throws {
    if runtime?.isActive != true { abandon() }
    lock.lock()
    let preparing = state == .preparing
    lock.unlock()
    guard preparing else { throw FileSystemError(.cancelled, "Sharing preparation was cancelled") }
  }

  /// Called on main immediately before UIKit presentation. Abort after this loses.
  func commitPresentation() throws {
    try requireRunning()
    lock.lock()
    defer { lock.unlock() }
    guard state == .preparing else { throw FileSystemError(.cancelled, "Sharing preparation was cancelled") }
    state = .presented
  }

  func onTeardown(_ callback: @escaping () -> Void) {
    lock.lock()
    let ended = state == .cancelled || state == .finished
    if !ended { teardown = callback }
    lock.unlock()
    if ended { callback() }
  }

  func cancel() throws { terminate(cancelPresented: false) }
  func abandon() { terminate(cancelPresented: true) }

  private func terminate(cancelPresented: Bool) {
    lock.lock()
    let cancellable = state == .ready || state == .preparing
    let abandoningPresented = cancelPresented && state == .presented
    guard cancellable || abandoningPresented else {
      lock.unlock()
      return
    }
    let wasPresented = state == .presented
    let wasLive = state != .ready
    state = .cancelled
    let callback = completion
    let teardown = teardown
    self.completion = nil
    self.teardown = nil
    lock.unlock()
    if wasLive { SharingFaultSeams.shared.operationEnded() }
    // Enqueue release before rejecting so an immediate JS retry queues behind it.
    if !wasPresented {
      let token = token
      DispatchQueue.main.async { FileSystemPresentationGate.release(token) }
    }
    teardown?()
    callback?(.failure(FileSystemError(.cancelled, "Sharing preparation was cancelled")))
  }

  func finish(_ result: Result<ShareResult, FileSystemError>) {
    lock.lock()
    guard state == .preparing || state == .presented else { lock.unlock(); return }
    state = .finished
    let callback = completion
    completion = nil
    teardown = nil
    lock.unlock()
    SharingFaultSeams.shared.operationEnded()
    callback?(result)
  }

  func fail(_ error: Error, cleanup: () throws -> Void) {
    lock.lock()
    let wasPreparing = state == .preparing
    let callback = wasPreparing ? completion : nil
    if wasPreparing { state = .finished; completion = nil; teardown = nil }
    lock.unlock()
    if wasPreparing { SharingFaultSeams.shared.operationEnded() }
    var failure = FileSystemError.convert(error)
    do { try cleanup() } catch {
      failure = failure.appendingCleanupFailure(error, label: "share cleanup")
      // After cancellation there is no pending Promise; the recoverable directory
      // is retried by the next sweep, which surfaces a persistent cleanup failure.
    }
    let token = token
    DispatchQueue.main.async { FileSystemPresentationGate.release(token) }
    callback?(.failure(failure))
  }
}
