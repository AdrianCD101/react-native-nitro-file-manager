import Foundation
import NitroModules

enum PickerRequest {
  /// Manual Promise bridges UIKit callbacks and prompt native cancellation. The
  /// operation is the only terminal arbiter; this code never races JS Promises.
  static func start<T>(operation spec: any HybridPickerOperationSpec, owner: PickerRuntimeLifetime,
    configure: () throws -> PickerConfiguration,
    onImportStart: ((Double) -> Void)? = nil,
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
      let configuration = try configure()
      PickerTestSeams.shared.requestStarted()
      let worker = DispatchQueue(label: "nitro.picker.request.\(UUID().uuidString)", qos: .userInitiated)
      DispatchQueue.main.async {
        DocumentPickerSession.present(operation: operation, configuration: configuration) { selected in
          worker.async {
            complete(
              selected, configuration: configuration, operation: operation, promise: promise,
              onImportStart: onImportStart, result: result)
          }
        }
      }
    } catch { operation.fail(error) }
    return promise
  }

  /// Runs on the request's worker after the chooser returns. A failure is decided
  /// before cleanup, so a cancellation during slow cleanup cannot replace it, and
  /// reported after it, so the caller never sees the failed request's staging (ADR 0021).
  private static func complete<T>(_ selected: Result<[URL], FileSystemError>, configuration: PickerConfiguration,
    operation: HybridPickerOperation, promise: Promise<T>,
    onImportStart: ((Double) -> Void)?, result: ([PickerPreparedEntry]) -> T) {
    var transaction: PickerImportTransaction?
    do {
      try operation.requireRunning()
      let urls = try selected.get()
      guard configuration.allowsMultiple || urls.count <= 1 else {
        throw FileSystemError(.invalidArgument, "The picker returned multiple entries for a single selection")
      }
      if !urls.isEmpty && !configuration.isDirectory && configuration.mode == .copy {
        // From here a cancellation is reported only after this staging is removed (ADR 0021).
        operation.ownCleanup()
        transaction = try PickerImportTransaction()
        onImportStart?(Double(urls.count))
      }
      if transaction != nil { try PickerHoldSeams.shared.pass(.beforecopy, cancelling: operation) }
      let prepared = try urls.map {
        try PickedDocument.prepare($0, configuration: configuration, operation: operation, transaction: transaction)
      }
      // Build objects while every source lease is retained, BEFORE commit.
      let value = result(prepared)
      if transaction != nil { try PickerHoldSeams.shared.pass(.beforecommit, cancelling: operation) }
      if try operation.commit(publish: { try transaction?.publish() }) {
        // The request is terminal here, so a failed hold can only reject the promise itself.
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
        // Failure is already terminal, so a hold timeout here changes only its status.
        try? PickerHoldSeams.shared.pass(.beforecleanup)
        staged.discard()
        // Ends the transaction before the report, so a retry can sweep anything left behind.
        transaction = nil
      }
      report?()
    }
    withExtendedLifetime(transaction) {}
  }
}
