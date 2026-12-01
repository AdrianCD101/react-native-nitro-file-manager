import Foundation
import NitroModules

enum PickerExportRequest {
  /// Validate on the caller's thread, verify and stage on a worker, present on main,
  /// then wrap the destination on the worker. Same terminal rules as `PickerRequest`.
  static func start(operation spec: any HybridPickerOperationSpec, owner: PickerRuntimeLifetime,
    file fileSpec: any HybridFileSpec, request: ExportFileRequest?) -> Promise<(any HybridFileSpec)?> {
    let promise = Promise<(any HybridFileSpec)?>()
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
      guard let file = fileSpec as? HybridFile else {
        throw FileSystemError(.invalidArgument, "Expected a File created by this library")
      }
      let configuration = try PickerConfiguration(export: request)
      let name = try suggestedName(request?.suggestedName)
      let source = file.location.fileSnapshot.access
      PickerTestSeams.shared.requestStarted()
      let worker = DispatchQueue(label: "nitro.picker.export.\(UUID().uuidString)", qos: .userInitiated)
      worker.async {
        prepare(source, named: name, configuration: configuration, operation: operation, promise: promise, worker: worker)
      }
    } catch { operation.fail(error) }
    return promise
  }

  private static func suggestedName(_ name: String?) throws -> String? {
    guard let name else { return nil }
    do { try FileSystemEntryName.validate(name) } catch {
      throw FileSystemError(.invalidArgument, "suggestedName must be a single filename without separators or control characters")
    }
    return name
  }

  /// Runs on the worker. The source's access and any staged copy stay alive until
  /// the chooser has returned, because UIKit reads the offered file asynchronously.
  private static func prepare(_ source: FileSystemAccessSnapshot, named name: String?, configuration: PickerConfiguration,
    operation: HybridPickerOperation, promise: Promise<(any HybridFileSpec)?>, worker: DispatchQueue) {
    do {
      try operation.requireRunning()
      try FileSystemEntryAccess.verify(source, isDirectory: false)
      var offered = configuration
      var staging: PickerExportStaging?
      if let name, name != source.url.lastPathComponent {
        staging = try PickerExportStaging(copying: source, named: name, operation: operation)
        offered.exporting = staging?.url
      } else {
        offered.exporting = source.url
      }
      try operation.requireRunning()
      let retained = staging
      DispatchQueue.main.async {
        DocumentPickerSession.present(operation: operation, configuration: offered) { selected in
          worker.async {
            // UIKit has finished with the offered file once the chooser reports back.
            // Discard the staged copy before settling, so a caller that inspects
            // staging right after the promise resolves never sees it (AP-21 iOS,
            // September 27, 2026: the copy outlived the resolution by a few ms).
            retained?.discard()
            complete(selected, operation: operation, promise: promise)
            withExtendedLifetime(source) {}
          }
        }
      }
    } catch { operation.fail(error) }
  }

  private static func complete(_ selected: Result<[URL], FileSystemError>, operation: HybridPickerOperation,
    promise: Promise<(any HybridFileSpec)?>) {
    do {
      try operation.requireRunning()
      let urls = try selected.get()
      guard let url = urls.first else {
        if try operation.commit() { promise.resolve(withResult: nil) }
        return
      }
      guard urls.count == 1 else {
        throw FileSystemError(.invalidArgument, "The export chooser returned multiple destinations")
      }
      guard url.isFileURL else { throw FileSystemError(.unsupportedScheme, "The export chooser did not return a file URL") }
      // The destination is opened in place under its own scope, like an `open`-mode pick.
      let lease = FileSystemScopedRoots.shared.acquire(url, isDirectory: false)
      let destination = FileSystemAccessSnapshot(URL(fileURLWithPath: url.path, isDirectory: false), lease: lease)
      try FileSystemEntryAccess.verify(destination, isDirectory: false)
      let value = HybridFile(snapshot: destination)
      if try operation.commit() { promise.resolve(withResult: value) }
    } catch { operation.fail(error) }
  }
}
