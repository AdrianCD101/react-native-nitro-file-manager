import Foundation
import NitroModules

final class HybridFileSystemFactory: HybridFileSystemFactorySpec {
  private var homeURL: URL {
    URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
  }

  var supportsPublish: Bool { true }

  var cacheDirectory: String {
    let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? homeURL.appendingPathComponent("Library/Caches", isDirectory: true)
    return URL(fileURLWithPath: directory.path, isDirectory: true).absoluteString
  }

  /// `Library/NoBackup/`, created and flagged on first access; the flag is re-applied each
  /// time because a restore from backup recreates the directory without it.
  var noBackupDirectory: String {
    let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first
      ?? homeURL.appendingPathComponent("Library", isDirectory: true)
    let directory = URL(fileURLWithPath: library.path, isDirectory: true).appendingPathComponent("NoBackup", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try? directory.setFileSystemExcludedFromBackup(true)
    return directory.absoluteString
  }

  var documentDirectory: String {
    let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
      ?? homeURL.appendingPathComponent("Documents", isDirectory: true)
    return URL(fileURLWithPath: directory.path, isDirectory: true).absoluteString
  }

  var bundleDirectory: String {
    URL(fileURLWithPath: Bundle.main.bundleURL.path, isDirectory: true).absoluteString
  }

  var libraryDirectory: String? {
    let directory = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first
      ?? homeURL.appendingPathComponent("Library", isDirectory: true)
    return URL(fileURLWithPath: directory.path, isDirectory: true).absoluteString
  }

  var externalCacheDirectory: String? { nil }
  var externalFilesDirectory: String? { nil }

  /// External storage volumes are unavailable on iOS.
  var externalFilesDirectories: [String] { [] }
  var downloadDirectory: String? { nil }
  var dcimDirectory: String? { nil }
  var picturesDirectory: String? { nil }
  var moviesDirectory: String? { nil }
  var musicDirectory: String? { nil }

  var appleSharedContainers: [String: String] {
    Bundle.main.fileSystemSharedContainers
  }

  func getTotalDiskSpace() throws -> Double {
    return try homeURL.fileSystemTotalCapacity()
  }

  func getAvailableDiskSpace() throws -> Double {
    return try homeURL.fileSystemAvailableCapacity()
  }

  func createRequestOperation() throws -> any HybridRequestOperationSpec { HybridRequestOperation() }

  func createPublishOperation() throws -> any HybridPublishOperationSpec { HybridPublishOperation() }

  func publish(operation: any HybridPublishOperationSpec, file: EntryReference, options: PublishRequest?) throws -> Promise<any HybridFileSpec> {
    guard let request = operation as? HybridPublishOperation else { throw FileSystemError(.invalidArgument, "Expected a publish operation created by this library") }
    try request.begin()
    let entry = try file.resolve()
    guard !entry.isDirectory else { throw FileSystemError(.isADirectory, "Publish requires a file") }
    guard let native = entry as? HybridFile else { throw FileSystemError(.invalidArgument, "Expected a file created by this library") }
    let source = native.snapshot
    return FileSystemIOQueue.parallel { try PublishCopy.copy(source, options: options, operation: request) }
  }

  func createFile(uri: String) throws -> any HybridFileSpec {
    return try HybridFile(uri: uri)
  }

  func createDirectory(uri: String) throws -> any HybridDirectorySpec {
    return try HybridDirectory(uri: uri)
  }

  func entry(uri: String) throws -> any HybridFileSystemEntrySpec {
    let url = try URL.makeFileSystemURL(uri)
    let snapshot = FileSystemAccessSnapshot(url)
    let value = try snapshot.withAccess { url in
      try FileSystemDirectIO.metadata(url)
    }
    if value.fileSystemIsDirectory {
      return try HybridDirectory(snapshot: snapshot.at(URL.makeFileSystemURL(uri, isDirectory: true)))
    }
    try FileSystemFileIO.requireRegular(value)
    return HybridFile(snapshot: snapshot)
  }

  /// Returns the entry at `uri`, or `nil` when the entry or an ancestor is missing.
  /// - Throws: An error for invalid URIs, denied access, or unsupported entry kinds.
  func findEntry(uri: String) throws -> (any HybridFileSystemEntrySpec)? {
    do {
      return try entry(uri: uri)
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return nil }
      throw failure
    }
  }
}
