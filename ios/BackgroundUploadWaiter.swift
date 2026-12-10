import Foundation
import NitroModules

/// A promise whose JS runtime ended no longer counts as waiting, so the outcome stays stored.
final class BackgroundUploadWaiter {
  let promise: Promise<BackgroundUploadResult>
  let operation: HybridTransferOperation
  let onProgress: ((ByteProgress) -> Void)?
  private weak var lifetime: NetworkRuntimeLifetime?

  init(
    promise: Promise<BackgroundUploadResult>, operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Void)?, lifetime: NetworkRuntimeLifetime
  ) {
    self.promise = promise
    self.operation = operation
    self.onProgress = onProgress
    self.lifetime = lifetime
  }

  var isAlive: Bool { lifetime?.isActive == true }
}
