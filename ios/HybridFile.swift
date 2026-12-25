import Foundation
import Darwin
import NitroModules
import UniformTypeIdentifiers

final class HybridFile: HybridFileSpec {
  let location: FileSystemLocation
  var url: URL { location.url }
  var snapshot: FileSystemAccessSnapshot { location.snapshot }

  init(snapshot: FileSystemAccessSnapshot, importedType: FileSystemImportedType? = nil) {
    location = FileSystemLocation(snapshot, importedType: importedType)
    super.init()
  }

  convenience init(url: URL) { self.init(snapshot: FileSystemAccessSnapshot(url)) }

  convenience init(uri: String) throws {
    let snapshot = FileSystemAccessSnapshot(try URL.makeFileSystemURL(uri))
    _ = try snapshot.withAccess { try FileSystemFileIO.metadata($0) }
    self.init(snapshot: snapshot)
  }

  var uri: String { url.absoluteString }
  var basename: String { url.lastPathComponent }
  var isDirectory: Bool { false }
  var parentUri: String? { url.deletingLastPathComponent().absoluteString }
  var exists: Bool { (try? metadata()) != nil }
  var size: Double? { (try? metadata()).map { Double($0.st_size) } }
  var modificationTime: Double? { (try? metadata())?.fileSystemModificationTime }
  var type: String? {
    let value = location.fileType
    if let imported = value.imported { return imported.mimeType }
    return UTType(filenameExtension: value.url.pathExtension)?.preferredMIMEType
  }
  var memorySize: Int { snapshot.lease == nil ? 0 : 1024 }

  /// Internal (tests reach it via `nativeEntryOf`): stop being a holder now. Idempotent; later
  /// calls through the JS object are a programming error.
  func dispose() { location.releaseAccess() }

  func info() throws -> EntryInfo {
    let captured = location.fileSnapshot
    return try captured.access.withAccess { url in
      let value = try FileSystemFileIO.metadata(url)
      let type: String?
      if let imported = captured.imported {
        type = imported.mimeType
      } else {
        type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
      }
      return EntryInfo(url: url, metadata: value, isDirectory: false, type: type)
    }
  }

  /// Stat-only getters must not pay for MIME resolution or construct a full snapshot.
  private func metadata() throws -> stat? {
    try snapshot.withAccess { try FileSystemFileIO.metadata($0) }
  }

  func touch(modificationTime: Double?) throws {
    let time = modificationTime ?? Date().timeIntervalSince1970 * 1000
    try snapshot.withAccess { try FileSystemTouch.touch($0, milliseconds: time) }
  }

  func contentUri() throws -> String { uri }

  func create(options: CreateOptions?) throws {
    try snapshot.withAccess { url in
      try FileSystemFileIO.withFile(url, writing: (options?.overwrite ?? false) ? .truncate : .createExclusive,
        intermediates: options?.intermediates ?? false) { _ in }
    }
  }

  func remove(options: DeleteOptions?) throws -> Promise<Void> {
    let source = snapshot
    let idempotent = options?.idempotent ?? false
    return FileSystemIOQueue.parallel {
      try source.withAccess { try FileSystemFileIO.remove($0, idempotent: idempotent) }
    }
  }

  func copy(
    to: any HybridFileSystemEntrySpec, operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    let source = snapshot
    let target = FileSystemRelocation.target(of: to)
    let overwrite = options?.overwrite ?? false
    let cleanup = CopyCleanup()
    return try FileRequest.run(operation: operation, onProgress: onProgress, onFailure: cleanup.removingCopy) { steps in
      try source.withAccess { url in
        let destination = try FileSystemRelocation.resolve(source: url, sourceIsDirectory: false, target: target)
        try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.copy(url, to: $0, isDirectory: false, overwrite: overwrite, steps: steps, cleanup: cleanup)
        }
      }
    }
  }

  func move(
    to: any HybridFileSystemEntrySpec, operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    let source = snapshot
    let location = location
    let target = FileSystemRelocation.target(of: to)
    let overwrite = options?.overwrite ?? false
    let cleanup = CopyCleanup()
    return try FileRequest.run(operation: operation, onProgress: onProgress, onFailure: cleanup.removingCopy) { steps in
      try source.withAccess { url in
        let destination = try FileSystemRelocation.resolve(source: url, sourceIsDirectory: false, target: target)
        let identity = try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.move(
            url, to: $0, isDirectory: false, overwrite: overwrite, steps: steps, cleanup: cleanup)
        }
        location.replace(source.relocated(to: destination, identity: identity))
      }
    }
  }

  func rename(newName: String) throws -> Promise<Void> {
    let source = snapshot
    let location = location
    return FileSystemIOQueue.parallel {
      try source.withAccess { url in
        let destination = FileSystemAccessSnapshot(try FileSystemRelocation.renameDestination(for: url, newName: newName, isDirectory: false))
        try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.rename(url, to: $0, isDirectory: false)
        }
        location.replace(source.relocated(to: destination, identity: .preserved))
      }
    }
  }

  func open(mode: FileOpenMode?) throws -> any HybridFileHandleSpec {
    let mode = mode ?? .read
    let source = snapshot
    let descriptor = try source.withAccess { try FileSystemFileIO.openHandle($0, mode: mode) }
    return HybridFileHandle(descriptor: descriptor, mode: mode, access: source)
  }

  /// Every file this backend reaches can seek, so this is `open(mode: .read)`.
  func openSequential() throws -> any HybridFileHandleSpec {
    try open(mode: .read)
  }

  func text() throws -> Promise<String> {
    let source = snapshot
    return FileSystemIOQueue.parallel { try source.withReadAccess { try FileSystemFileIO.text($0) } }
  }

  func base64() throws -> Promise<String> {
    let source = snapshot
    return FileSystemIOQueue.parallel { try source.withReadAccess { try FileSystemFileIO.data($0).base64EncodedString() } }
  }

  func bytes() throws -> Promise<ArrayBuffer> {
    let source = snapshot
    return FileSystemIOQueue.parallel { try source.withReadAccess { try FileSystemFileIO.arrayBuffer($0) } }
  }

  func readCaptureDateTags() throws -> Promise<CaptureDateTags> {
    let source = snapshot
    return FileSystemIOQueue.parallel { try source.withReadAccess { try CaptureDateTags(contentsOf: $0) } }
  }

  func readCaptureLocation() throws -> Promise<CaptureLocation?> {
    let source = snapshot
    return FileSystemIOQueue.parallel { try source.withReadAccess { try CaptureLocation(contentsOf: $0) } }
  }

  func writeText(text: String, options: WriteOptions?) throws -> Promise<Void> {
    let source = snapshot
    let append = options?.append ?? false
    return FileSystemIOQueue.parallel {
      try source.withAccess { try FileSystemFileIO.writeText(text, to: $0, append: append) }
    }
  }

  func writeBase64(base64: String, options: WriteOptions?) throws -> Promise<Void> {
    let source = snapshot
    let append = options?.append ?? false
    return FileSystemIOQueue.parallel {
      let data = try Data(fileSystemBase64: base64)
      try source.withAccess { try FileSystemFileIO.write(data, to: $0, append: append) }
    }
  }

  func writeBytes(bytes: ArrayBuffer, options: WriteOptions?) throws -> Promise<Void> {
    let source = snapshot
    let append = options?.append ?? false
    // JS-owned input is copied before leaving the JS call; native-owned input is retained.
    let data = bytes.toData(copyIfNeeded: true)
    return FileSystemIOQueue.parallel {
      try source.withAccess { try FileSystemFileIO.write(data, to: $0, append: append) }
    }
  }

  func hash(
    algorithm: HashAlgorithm, operation: any HybridRequestOperationSpec, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<String> {
    let source = snapshot
    return try FileRequest.run(operation: operation, onProgress: onProgress) { steps in
      try source.withReadAccess { try FileSystemFileHash.digest($0, algorithm: algorithm, steps: steps) }
    }
  }

  func watch(options: WatchOptions?) throws -> any HybridFileSystemWatcherSpec {
    try HybridFileSystemWatcher(access: snapshot, isDirectory: false, options: options)
  }
}
