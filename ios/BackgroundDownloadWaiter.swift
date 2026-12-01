import Foundation
import NitroModules

/// One JS promise waiting on a background download: the start's, or an attach's. A promise
/// whose JS runtime has ended no longer counts as JS waiting, so the outcome stays stored for
/// the next attach.
final class BackgroundDownloadWaiter {
  let promise: Promise<any HybridFileSpec>
  let operation: HybridTransferOperation
  let onProgress: ((ByteProgress) -> Void)?
  private weak var lifetime: NetworkRuntimeLifetime?

  init(
    promise: Promise<any HybridFileSpec>, operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Void)?, lifetime: NetworkRuntimeLifetime
  ) {
    self.promise = promise
    self.operation = operation
    self.onProgress = onProgress
    self.lifetime = lifetime
  }

  var isAlive: Bool { lifetime?.isActive == true }
}
