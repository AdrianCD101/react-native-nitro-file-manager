import Foundation
import NitroModules

/// A media library pick: the photo picker's items are loaded into one import transaction and
/// published together, or none are (ADR-0007, ADR-0043). The operation is the only terminal
/// arbiter, as for document picks.
enum MediaPickerRequest {
  static func start<T>(operation spec: any HybridPickerOperationSpec, owner: PickerRuntimeLifetime,
    request: NitroFileManagerPickMediaRequest?, multiple: Bool, onImportStart: @escaping (Double) -> Void,
    result: @escaping @Sendable ([PickerPreparedEntry]) -> T) -> Promise<T> {
    let promise = Promise<T>()
    guard let operation = spec as? HybridPickerOperation, operation.belongs(to: owner) else {
      promise.reject(withError: FileSystemError(.invalidArgument, "Expected a picker operation from this library"))
      return promise
    }
    do {
      guard try operation.bind(reject: { promise.reject(withError: $0) }) else { return promise }
    } catch {
      promise.reject(withError: error)
      return promise
    }
    do {
      let configuration = try MediaPickerConfiguration(request: request, multiple: multiple)
      PickerTestSeams.shared.requestStarted()
      let worker = DispatchQueue(label: "nitro.picker.media.\(UUID().uuidString)", qos: .userInitiated)
      DispatchQueue.main.async {
        MediaPickerSession.present(operation: operation, configuration: configuration) { selected in
          worker.async {
            complete(selected, configuration: configuration, operation: operation, onImportStart: onImportStart,
              promise: promise, result: result)
          }
        }
      }
    } catch { operation.fail(error) }
    return promise
  }

  /// Runs on the request's worker after the picker answers. As for document picks, a failure is
  /// decided before cleanup and reported after it (ADR-0021).
  private static func complete<T>(_ selected: Result<[NSItemProvider], FileSystemError>,
    configuration: MediaPickerConfiguration, operation: HybridPickerOperation, onImportStart: (Double) -> Void,
    promise: Promise<T>, result: ([PickerPreparedEntry]) -> T) {
    var transaction: PickerImportTransaction?
    do {
      try operation.requireRunning()
      let providers = Array(try selected.get().prefix(configuration.maximumCount))
      // Check the whole batch before anything is copied, as Android does.
      let types = try providers.map { try configuration.contentType(of: $0) }
      var prepared: [PickerPreparedEntry] = []
      if !providers.isEmpty {
        onImportStart(Double(providers.count))
        // From here a cancellation is reported only after this staging is removed (ADR-0021).
        operation.ownCleanup()
        let staged = try PickerImportTransaction()
        transaction = staged
        try PickerHoldSeams.shared.pass(.beforecopy, cancelling: operation)
        prepared = try zip(providers, types).map { provider, type in
          try PickedMediaItem.load(provider, as: type, operation: operation, transaction: staged)
        }
        try PickerHoldSeams.shared.pass(.beforecommit, cancelling: operation)
      }
      // Build objects BEFORE commit, as document picks do.
      let value = result(prepared)
      if try operation.commit(publish: { try transaction?.publish() }) {
        if transaction != nil {
          do { try PickerHoldSeams.shared.pass(.aftercommit) } catch {
            promise.reject(withError: FileSystemError.convert(error))
            return
          }
        }
        promise.resolve(withResult: value)
      } else if transaction != nil {
        // Cancelled before publication: remove the staging, then report the cancellation.
        let report = operation.decideFailure(FileSystemError(.cancelled, "The picker was cancelled"))
        transaction?.discard()
        transaction = nil
        report?()
      }
    } catch {
      let report = operation.decideFailure(error)
      if let staged = transaction {
        try? PickerHoldSeams.shared.pass(.beforecleanup)
        staged.discard()
        transaction = nil
      }
      report?()
    }
    withExtendedLifetime(transaction) {}
  }
}
