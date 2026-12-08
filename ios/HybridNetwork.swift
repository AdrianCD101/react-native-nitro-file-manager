import Foundation
import NitroModules

/// The `Network` root. Captures each request's inputs on the JS thread and starts the transfer on
/// its own URLSession. Creating it loads nothing: a session exists only while a transfer runs,
/// and a background session only while a background transfer has a record or the system
/// delivers its events.
final class HybridNetwork: HybridNetworkSpec {
  /// Promises waiting on a background download stop counting once this root's runtime ends.
  private let lifetime = NetworkRuntimeLifetime()

  override init() {
    super.init()
    // Creating the root is the app using Network: transfers that ended meanwhile get stored.
    BackgroundDownloads.shared.wake()
    BackgroundUploads.shared.wake()
  }

  deinit { lifetime.invalidate() }

  func dispose() { lifetime.invalidate() }

  func createOperation() throws -> any HybridTransferOperationSpec { HybridTransferOperation() }

  func download(
    operation: any HybridTransferOperationSpec, url: String, destination: EntryReference,
    request: DownloadRequest, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<any HybridFileSpec> {
    do {
      let transfer = try HybridTransferOperation.of(operation)
      guard let target = FileSystemRelocation.target(of: try destination.resolve()) else {
        throw FileSystemError(.invalidArgument, "Destination must be a File or Directory from this library")
      }
      let plan = DownloadPlan(
        request: try URLRequest.fileSystemTransfer(url, headers: request.headers),
        headers: request.headers ?? [:],
        overwrite: request.overwrite ?? false,
        resumable: request.resumable ?? false,
        target: target.isDirectory ? .namedInFolder(target.snapshot) : .exactFile(target.snapshot))
      return DownloadTransfer.start(operation: transfer, plan: plan, onProgress: onProgress)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  func resumeDownload(
    operation: any HybridTransferOperationSpec, resumeData: String, request: ResumeDownloadRequest,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<any HybridFileSpec> {
    do {
      let transfer = try HybridTransferOperation.of(operation)
      let data = try DownloadResumeData.decode(resumeData)
      let headers = request.headers ?? data.headers
      let plan = DownloadPlan(
        request: try URLRequest.fileSystemTransfer(request.url ?? data.url, headers: headers),
        headers: headers,
        overwrite: data.overwrite,
        resumable: true,
        target: .resumed(data, folder: try data.folderSnapshot()))
      return DownloadTransfer.start(operation: transfer, plan: plan, onProgress: onProgress)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  func discardResumeData(resumeData: String) throws -> Promise<Void> {
    FileSystemIOQueue.parallel { try DownloadPartialFile.discard(DownloadResumeData.decode(resumeData)) }
  }

  func upload(
    operation: any HybridTransferOperationSpec, source: EntryReference, url: String, request: UploadRequest,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<UploadResult> {
    do {
      let transfer = try HybridTransferOperation.of(operation)
      guard let file = try source.resolve() as? HybridFile else {
        throw FileSystemError(.invalidArgument, "Expected a File created by this library")
      }
      var urlRequest = try URLRequest.fileSystemTransfer(url, headers: request.headers)
      urlRequest.httpMethod = (request.method ?? .post).stringValue
      let plan = UploadPlan(
        request: urlRequest,
        source: file.snapshot,
        contentType: request.mimeType ?? file.type ?? "application/octet-stream",
        multipart: request.multipart)
      return UploadTransfer.start(operation: transfer, plan: plan, onProgress: onProgress)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  var supportsBackgroundDownloads: Bool { BackgroundDownloads.shared.isSupported }

  func backgroundDownload(
    operation: any HybridTransferOperationSpec, url: String, destination: EntryReference,
    request: BackgroundDownloadRequest, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<any HybridFileSpec> {
    do {
      guard BackgroundDownloads.shared.isSupported else {
        throw FileSystemError(.unsupported, "This device cannot run background downloads")
      }
      let transfer = try HybridTransferOperation.of(operation)
      let draft = try StoredBackgroundDownload(url: url, destination: destination, request: request)
      return BackgroundDownloads.shared.start(draft, operation: transfer, onProgress: onProgress, lifetime: lifetime)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  func pendingBackgroundDownloads() throws -> Promise<[BackgroundDownloadRecord]> {
    BackgroundDownloads.shared.pending()
  }

  func attachBackgroundDownload(
    operation: any HybridTransferOperationSpec, id: String, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<any HybridFileSpec> {
    do {
      let transfer = try HybridTransferOperation.of(operation)
      return BackgroundDownloads.shared.attach(to: id, operation: transfer, onProgress: onProgress, lifetime: lifetime)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  var supportsBackgroundUploads: Bool { BackgroundUploads.shared.isSupported }

  func backgroundUpload(
    operation: any HybridTransferOperationSpec, source: EntryReference, url: String,
    request: BackgroundUploadRequest, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<BackgroundUploadResult> {
    do {
      guard BackgroundUploads.shared.isSupported else {
        throw FileSystemError(.unsupported, "This device cannot run background uploads")
      }
      let transfer = try HybridTransferOperation.of(operation)
      guard let file = try source.resolve() as? HybridFile else {
        throw FileSystemError(.invalidArgument, "Expected a File created by this library")
      }
      let draft = try StoredBackgroundUpload(
        url: url, source: file.snapshot,
        fileContentType: request.mimeType ?? file.type ?? "application/octet-stream", request: request)
      return BackgroundUploads.shared.start(
        draft, source: file.snapshot, operation: transfer, onProgress: onProgress, lifetime: lifetime)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }

  func pendingBackgroundUploads() throws -> Promise<[BackgroundUploadRecord]> {
    BackgroundUploads.shared.pending()
  }

  func attachBackgroundUpload(
    operation: any HybridTransferOperationSpec, id: String, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<BackgroundUploadResult> {
    do {
      let transfer = try HybridTransferOperation.of(operation)
      return BackgroundUploads.shared.attach(to: id, operation: transfer, onProgress: onProgress, lifetime: lifetime)
    } catch {
      return Promise.rejected(withError: FileSystemError.convert(error))
    }
  }
}
