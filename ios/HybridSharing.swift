import NitroModules

final class HybridSharing: HybridSharingSpec {
  private let lifetime = SharingRuntimeLifetime()

  func open(file: EntryReference) throws -> Promise<ShareResult> {
    OpenInRequest.start(file: try file.resolveFile(), owner: lifetime)
  }

  deinit { lifetime.invalidate() }
  func dispose() { lifetime.invalidate() }

  func createOperation() throws -> any HybridSharingOperationSpec {
    let operation = HybridSharingOperation(runtime: lifetime)
    try lifetime.track(operation)
    return operation
  }

  func share(operation: any HybridSharingOperationSpec, request: ShareRequest,
    onProgress: ((ShareProgress) -> Void)?) throws -> Promise<ShareResult> {
    SharingRequest.start(operation: operation, owner: lifetime, request: request, onProgress: onProgress)
  }
}
