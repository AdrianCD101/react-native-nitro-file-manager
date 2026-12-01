import Foundation
import NitroModules

final class HybridDirectory: HybridDirectorySpec {
  let location: FileSystemLocation
  var url: URL { location.url }
  var snapshot: FileSystemAccessSnapshot { location.snapshot }

  init(snapshot: FileSystemAccessSnapshot) {
    location = FileSystemLocation(snapshot)
    super.init()
  }

  convenience init(url: URL) { self.init(snapshot: FileSystemAccessSnapshot(url)) }

  convenience init(uri: String) throws {
    let snapshot = FileSystemAccessSnapshot(try URL.makeFileSystemURL(uri, isDirectory: true))
    _ = try snapshot.withAccess { try FileSystemDirectoryIO.metadata($0) }
    self.init(snapshot: snapshot)
  }

  var uri: String { url.absoluteString }
  var basename: String { url.path == "/" ? "" : url.lastPathComponent }
  var isDirectory: Bool { true }
  var parentUri: String? { url.path == "/" ? nil : url.deletingLastPathComponent().absoluteString }
  var exists: Bool { (try? info().exists) ?? false }
  var modificationTime: Double? { try? info().modificationTime }
  var creationTime: Double? { try? info().creationTime }
  var memorySize: Int { snapshot.lease == nil ? 0 : 1024 }

  /// Internal (the public wrapper hides it; tests reach it with `nativeEntryOf`): stop
  /// being a holder now instead of at collection. Idempotent. Nitro then clears the JS
  /// object's native state, so later calls through it are a programming error.
  func dispose() { location.releaseAccess() }

  func info() throws -> EntryInfo {
    try snapshot.withAccess { url in
      let value = try FileSystemDirectoryIO.metadata(url)
      return EntryInfo(url: url, metadata: value, isDirectory: true, type: nil)
    }
  }

  func touch(modificationTime: Double?) throws {
    let time = modificationTime ?? Date().timeIntervalSince1970 * 1000
    try snapshot.withAccess { try FileSystemTouch.touch($0, milliseconds: time) }
  }

  /// Creates this directory, preserving an existing one when `options.idempotent` is true.
  /// - Throws: An error if a file occupies the location or directory creation fails.
  func create(options: CreateOptions?) throws {
    try snapshot.withAccess { url in
      if options?.idempotent == true, try FileSystemDirectoryIO.metadata(url) != nil { return }
      try FileSystemDirectoryIO.create(url, intermediates: options?.intermediates ?? false)
    }
  }

  func remove(options: DeleteOptions?) throws -> Promise<Void> {
    let source = snapshot
    let idempotent = options?.idempotent ?? false
    return FileSystemIOQueue.parallel {
      try source.withAccess { try FileSystemDirectoryIO.remove($0, idempotent: idempotent) }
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
        let destination = try FileSystemRelocation.resolve(source: url, sourceIsDirectory: true, target: target)
        try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.copy(url, to: $0, isDirectory: true, overwrite: overwrite, steps: steps, cleanup: cleanup)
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
        let destination = try FileSystemRelocation.resolve(source: url, sourceIsDirectory: true, target: target)
        let identity = try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.move(
            url, to: $0, isDirectory: true, overwrite: overwrite, steps: steps, cleanup: cleanup)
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
        let destination = FileSystemAccessSnapshot(try FileSystemRelocation.renameDestination(for: url, newName: newName, isDirectory: true))
        try destination.withRelocationAccess(from: source) {
          try FileSystemRelocation.rename(url, to: $0, isDirectory: true)
        }
        location.replace(source.relocated(to: destination, identity: .preserved))
      }
    }
  }

  /// Children dropped by a stopped request release their access as they are deallocated.
  func list(operation: any HybridRequestOperationSpec) throws -> Promise<any HybridDirectoryListingSpec> {
    let source = snapshot
    return try FileRequest.run(operation: operation) { steps in
      try source.withListAccess { url in
        let entries = try FileSystemDirectoryIO.list(url, afterEntry: steps.afterStep).map { child -> any HybridFileSystemEntrySpec in
          let snapshot = source.at(try url.fileSystemChild(child.name, isDirectory: child.isDirectory))
          return FileSystemEntryAccess.makeEntry(snapshot, isDirectory: child.isDirectory)
        }
        return HybridDirectoryListing(entries: entries)
      }
    }
  }

  func getSize(operation: any HybridRequestOperationSpec) throws -> Promise<Double> {
    let source = snapshot
    return try FileRequest.run(operation: operation) { steps in
      try source.withAccess { try FileSystemDirectorySize.size(of: $0, afterEntry: steps.afterStep) }
    }
  }

  func listInfo(operation: any HybridRequestOperationSpec) throws -> Promise<[EntryInfo]> {
    let source = snapshot
    return try FileRequest.run(operation: operation) { steps in
      try source.withAccess { try FileSystemDirectoryInfo.list($0, afterEntry: steps.afterStep) }
    }
  }

  func createFile(name: String, mimeType: String?) throws -> any HybridFileSpec {
    try FileSystemEntryName.validate(name)
    let source = snapshot
    return try source.withAccess { url in
      let child = source.at(try url.fileSystemChild(name, isDirectory: false))
      try FileSystemFileIO.withFile(child.url, writing: .createExclusive) { _ in }
      return HybridFile(snapshot: child)
    }
  }

  func createDirectory(name: String) throws -> any HybridDirectorySpec {
    try FileSystemEntryName.validate(name)
    let source = snapshot
    return try source.withAccess { url in
      let child = source.at(try url.fileSystemChild(name, isDirectory: true))
      try FileSystemDirectoryIO.create(child.url, intermediates: false)
      return HybridDirectory(snapshot: child)
    }
  }

  func watch(options: WatchOptions?) throws -> any HybridFileSystemWatcherSpec {
    try HybridFileSystemWatcher(access: snapshot, isDirectory: true, options: options)
  }
}
