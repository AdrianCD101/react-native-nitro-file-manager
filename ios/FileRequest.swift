import NitroModules

/// Runs a result-building request and commits only after work has released its resources.
enum FileRequest {
  static func run<T>(
    operation: any HybridRequestOperationSpec, onProgress: ((ByteProgress) -> Void)? = nil,
    onFailure: @escaping (Error) -> Error = { $0 }, work: @escaping (RequestSteps) throws -> T
  ) throws -> Promise<T> {
    guard let request = operation as? HybridRequestOperation else { throw FileSystemError(.invalidArgument, "Invalid request operation") }
    return FileSystemIOQueue.parallel {
      try request.begin()
      let steps = RequestSteps(operation: request, progress: onProgress.map(ByteProgressReporter.init))
      defer { steps.finish() }
      do {
        let result = try work(steps)
        // A request with no chunks must still park its claimed hold before committing.
        try steps.complete()
        return result
      } catch {
        let failure: Error
        do {
          try request.requireActive()
          failure = error
        } catch {
          failure = error
        }
        throw onFailure(failure)
      }
    }
  }
}
