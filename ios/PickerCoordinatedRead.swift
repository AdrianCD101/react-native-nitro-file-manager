import Foundation

enum PickerCoordinatedRead {
  /// Coordination can download a cloud item. Always called on a worker queue.
  static func perform<T>(_ source: FileSystemAccessSnapshot, operation: HybridPickerOperation? = nil,
    _ work: (URL) throws -> T) throws -> T {
    try source.withAccess { url in
      let coordinator = NSFileCoordinator()
      let unregisterCancellation = operation?.onCancellation { coordinator.cancel() }
      defer { unregisterCancellation?() }
      // Do not begin Foundation coordination after a cancellation raced the
      // provider-handle registration. The post-coordinate checkpoint below
      // covers cancellation while Foundation is waiting or in the accessor.
      try operation?.requireRunning()
      var coordinationError: NSError?
      var result: Result<T, Error>?
      coordinator.coordinate(readingItemAt: url, options: .withoutChanges, error: &coordinationError) { readable in
        result = Result { try work(readable) }
      }
      // Cancellation can make a coordinator return without invoking the
      // accessor. Preserve the operation's terminal error over Foundation's
      // provider-specific cancellation NSError.
      try operation?.requireRunning()
      if let result {
        switch result {
        case .failure(let error): throw error
        case .success(let value):
          if let coordinationError { throw FileSystemError.convert(coordinationError) }
          return value
        }
      }
      if let coordinationError { throw FileSystemError.convert(coordinationError) }
      throw FileSystemError(.ioError, "The provider did not supply a readable item")
    }
  }
}
