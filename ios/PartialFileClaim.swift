import Foundation

/// A foreground download's hold on the partial file it writes. A resume takes the file over from a
/// download that still runs, so two never write it at once (ADR-0027).
final class PartialFileClaim: @unchecked Sendable {
  private static let lock = NSLock()
  private static var claims: [String: PartialFileClaim] = [:]

  private let partialName: String
  private let operation: HybridTransferOperation
  /// Called once this claim is released.
  private var next: (() -> Void)?

  private init(partialName: String, operation: HybridTransferOperation) {
    self.partialName = partialName
    self.operation = operation
  }

  /// Cancels the download that holds the file, if any, and calls `ready` once it has stopped.
  static func take(
    _ partialName: String, for operation: HybridTransferOperation, ready: @escaping () -> Void = {}
  ) -> PartialFileClaim {
    let claim = PartialFileClaim(partialName: partialName, operation: operation)
    lock.lock()
    let previous = claims.updateValue(claim, forKey: partialName)
    previous?.next = ready
    lock.unlock()
    if let previous {
      previous.operation.cancelIfActive()
    } else {
      ready()
    }
    return claim
  }

  func release() {
    Self.lock.lock()
    if Self.claims[partialName] === self { Self.claims[partialName] = nil }
    let next = self.next
    self.next = nil
    Self.lock.unlock()
    next?()
  }
}
