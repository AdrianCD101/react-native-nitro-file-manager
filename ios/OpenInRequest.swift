import Foundation
import NitroModules

enum OpenInRequest {
  /// Reserve presentation, validate the captured source on a worker, then hand it to UIKit.
  static func start(file spec: any HybridFileSpec, owner: SharingRuntimeLifetime) -> Promise<ShareResult> {
    let promise = Promise<ShareResult>()
    guard let file = spec as? HybridFile else {
      promise.reject(withError: FileSystemError(.invalidArgument, "Expected a file created by this library"))
      return promise
    }
    let captured = file.location.fileSnapshot
    let operation = HybridSharingOperation(runtime: owner)
    do {
      try owner.track(operation)
      guard try operation.bind({ result in
        switch result {
        case .success(let value): promise.resolve(withResult: value)
        case .failure(let error): promise.reject(withError: error)
        }
      }) else { return promise }
    } catch {
      promise.reject(withError: FileSystemError.convert(error))
      return promise
    }
    let worker = DispatchQueue(label: "nitro.open-in.\(operation.token)", qos: .userInitiated)
    DispatchQueue.main.async {
      do {
        try operation.requireRunning()
        try FileSystemPresentationGate.acquire(operation.token)
        _ = try SharingSession.presenter()
        worker.async {
          do {
            try operation.requireRunning()
            let source = try OpenInSource(capturing: captured.access, importedType: captured.imported)
            DispatchQueue.main.async {
              OpenInSession(operation: operation, source: source).present()
            }
          } catch { operation.fail(error, cleanup: {}) }
        }
      } catch { operation.fail(error, cleanup: {}) }
    }
    return promise
  }
}
