import Foundation
import NitroModules

enum SharingRequest {
  static func start(operation spec: any HybridSharingOperationSpec, owner: SharingRuntimeLifetime,
    request: ShareRequest, onProgress: ((ShareProgress) -> Void)?) -> Promise<ShareResult> {
    let promise = Promise<ShareResult>()
    guard let operation = spec as? HybridSharingOperation, operation.belongs(to: owner) else {
      promise.reject(withError: FileSystemError(.invalidArgument, "Expected a share operation from this library"))
      return promise
    }
    do {
      guard try operation.bind({ result in
        switch result {
        case .success(let result): promise.resolve(withResult: result)
        case .failure(let error): promise.reject(withError: error)
        }
      }) else { return promise }
    } catch {
      promise.reject(withError: FileSystemError.convert(error))
      return promise
    }
    do {
      guard !request.files.isEmpty else { throw FileSystemError(.invalidArgument, "Share at least one file") }
      let sources = try request.files.enumerated().map { try SharingSource($0.element.resolveFile(), index: $0.offset) }
      let worker = DispatchQueue(label: "nitro.sharing.\(operation.token)", qos: .userInitiated)
      DispatchQueue.main.async {
        do {
          try operation.requireRunning()
          try FileSystemPresentationGate.acquire(operation.token)
          _ = try SharingSession.presenter()
          worker.async {
            prepare(sources, operation: operation, worker: worker, text: request.text, subject: request.subject,
              excludedActivityTypes: request.iosExcludedActivityTypes ?? [], onProgress: onProgress)
          }
        } catch { operation.fail(error, cleanup: {}) }
      }
    } catch { operation.fail(error, cleanup: {}) }
    return promise
  }

  private static func prepare(_ sources: [SharingSource], operation: HybridSharingOperation,
    worker: DispatchQueue, text: String?, subject: String?, excludedActivityTypes: [String],
    onProgress: ((ShareProgress) -> Void)?) {
    var store: SharingStore?
    do {
      try operation.requireRunning()
      let batch = try SharingStore.create(sources: sources.map { $0.access.url }, operation: operation)
      store = batch
      try SharingTestSeams.shared.pass(.beforeFirstRead, batch: batch.id)
      let progress = SharingProgressReporter(sources: sources, notify: onProgress)
      var attachments: [SharingAttachment] = []
      for (index, source) in sources.enumerated() {
        try operation.requireRunning()
        let destination = try batch.makeDestination(name: source.name, index: index)
        try PickerCoordinatedRead.perform(source.access) { readable in
          try SharingCopyIO.copy(readable, to: destination, index: index, operation: operation) { progress.wrote($0) }
        }
        progress.completedFile()
        attachments.append(SharingAttachment(url: destination, mimeType: source.mimeType))
      }
      try operation.requireRunning()
      try batch.arm()
      try SharingTestSeams.shared.pass(.beforePresentation, batch: batch.id)
      progress.emit(final: true)
      let prepared = attachments
      DispatchQueue.main.async {
        do {
          try SharingSession(operation: operation, store: batch)
            .present(prepared, text: text, subject: subject, excludedActivityTypes: excludedActivityTypes,
              worker: worker)
        } catch { worker.async { operation.fail(error) { try batch.discard() } } }
      }
    } catch { operation.fail(error) { try store?.discard() } }
  }
}
