import Foundation
import Dispatch
import NitroModules

enum FileSystemIOQueue {
  // Keep file work four-wide, matching Android's dispatcher.
  private static let maximumConcurrentOperations = 4

  private static let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.filesystem.io"
    queue.qualityOfService = .userInitiated
    queue.maxConcurrentOperationCount = Self.maximumConcurrentOperations
    queue.underlyingQueue = DispatchQueue(
      label: "nitro.filesystem.io.workers",
      qos: .userInitiated,
      attributes: .concurrent
    )
    return queue
  }()

  /// A manual Promise because `Promise.parallel` takes a `DispatchQueue`, which cannot
  /// cap concurrency; only the `OperationQueue` above bounds file work to four.
  static func parallel<T>(_ operation: @escaping @Sendable () throws -> T) -> Promise<T> {
    let promise = Promise<T>()
    queue.addOperation {
      do {
        promise.resolve(withResult: try operation())
      } catch {
        promise.reject(withError: FileSystemError.convert(error))
      }
    }
    return promise
  }
}
