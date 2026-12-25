import Foundation
import NitroModules

/// Owns the native entries without creating a C++ bridge wrapper for each child.
final class HybridDirectoryListing: HybridDirectoryListingSpec {
  /// No synchronization: every bridge call and `dispose()` arrive on the owning JS
  /// thread, and picker, sharing and gallery inputs resolve children there too.
  private var entries: [(any HybridFileSystemEntrySpec)?]
  let kinds: [Double]
  let memorySize: Int

  init(entries: [any HybridFileSystemEntrySpec]) {
    self.entries = entries
    kinds = entries.map { $0.isDirectory ? 1 : 0 }
    memorySize = entries.reduce(0) { $0 + max(512, $1.memorySize) }
    super.init()
  }

  private func slot(_ index: Double) throws -> Int {
    guard index.isFinite, index >= 0, index < Double(entries.count), index.rounded(.towardZero) == index else {
      throw FileSystemError(.invalidArgument, "Invalid listing index")
    }
    return Int(index)
  }

  func entry(_ index: Double) throws -> any HybridFileSystemEntrySpec {
    guard let entry = entries[try slot(index)] else {
      throw FileSystemError(.invalidArgument, "The listed entry was disposed")
    }
    return entry
  }

  private func file(_ index: Double) throws -> any HybridFileSpec {
    guard let file = try entry(index) as? any HybridFileSpec else {
      throw FileSystemError(.invalidArgument, "Expected a listed file")
    }
    return file
  }

  private func directory(_ index: Double) throws -> any HybridDirectorySpec {
    guard let directory = try entry(index) as? any HybridDirectorySpec else {
      throw FileSystemError(.invalidArgument, "Expected a listed directory")
    }
    return directory
  }

  func release(index: Double) throws {
    let position = try slot(index)
    let entry = entries[position]
    entries[position] = nil
    entry?.dispose()
  }

  func dispose() {
    let previous = entries
    entries = Array(repeating: nil, count: entries.count)
    previous.forEach { $0?.dispose() }
  }

  func uri(index: Double) throws -> String { try entry(index).uri }
  func basename(index: Double) throws -> String { try entry(index).basename }
  func exists(index: Double) throws -> Bool { try entry(index).exists }
  func isDirectory(index: Double) throws -> Bool { try entry(index).isDirectory }
  func modificationTime(index: Double) throws -> Double? { try entry(index).modificationTime }
  func parentUri(index: Double) throws -> String? { try entry(index).parentUri }
  func create(index: Double, options: CreateOptions?) throws -> Void { try entry(index).create(options: options) }
  func info(index: Double) throws -> EntryInfo { try entry(index).info() }
  func remove(index: Double, options: DeleteOptions?) throws -> Promise<Void> { try entry(index).remove(options: options) }
  func rename(index: Double, newName: String) throws -> Promise<Void> { try entry(index).rename(newName: newName) }
  func watch(index: Double, options: WatchOptions?) throws -> (any HybridFileSystemWatcherSpec) { try entry(index).watch(options: options) }
  func touch(index: Double, modificationTime: Double?) throws -> Void { try entry(index).touch(modificationTime: modificationTime) }
  func size(index: Double) throws -> Double? { try file(index).size }
  func type(index: Double) throws -> String? { try file(index).type }
  func open(index: Double, mode: FileOpenMode?) throws -> (any HybridFileHandleSpec) { try file(index).open(mode: mode) }
  func openSequential(index: Double) throws -> (any HybridFileHandleSpec) { try file(index).openSequential() }
  func text(index: Double) throws -> Promise<String> { try file(index).text() }
  func base64(index: Double) throws -> Promise<String> { try file(index).base64() }
  func bytes(index: Double) throws -> Promise<ArrayBuffer> { try file(index).bytes() }
  func writeText(index: Double, text: String, options: WriteOptions?) throws -> Promise<Void> { try file(index).writeText(text: text, options: options) }
  func writeBase64(index: Double, base64: String, options: WriteOptions?) throws -> Promise<Void> { try file(index).writeBase64(base64: base64, options: options) }
  func writeBytes(index: Double, bytes: ArrayBuffer, options: WriteOptions?) throws -> Promise<Void> { try file(index).writeBytes(bytes: bytes, options: options) }
  func hash(index: Double, algorithm: HashAlgorithm, operation: any HybridRequestOperationSpec, onProgress: ((ByteProgress) -> Void)?) throws -> Promise<String> {
    try file(index).hash(algorithm: algorithm, operation: operation, onProgress: onProgress)
  }
  func readCaptureDateTags(index: Double) throws -> Promise<CaptureDateTags> { try file(index).readCaptureDateTags() }
  func readCaptureLocation(index: Double) throws -> Promise<CaptureLocation?> { try file(index).readCaptureLocation() }
  func contentUri(index: Double) throws -> String { try file(index).contentUri() }
  func getSize(index: Double, operation: any HybridRequestOperationSpec) throws -> Promise<Double> { try directory(index).getSize(operation: operation) }
  func list(index: Double, operation: any HybridRequestOperationSpec) throws -> Promise<(any HybridDirectoryListingSpec)> { try directory(index).list(operation: operation) }
  func listInfo(index: Double, operation: any HybridRequestOperationSpec) throws -> Promise<[EntryInfo]> { try directory(index).listInfo(operation: operation) }
  func createFile(index: Double, name: String, mimeType: String?) throws -> (any HybridFileSpec) { try directory(index).createFile(name: name, mimeType: mimeType) }
  func createDirectory(index: Double, name: String) throws -> (any HybridFileSystemEntrySpec) { try directory(index).createDirectory(name: name) }
  func copyTo(
    index: Double, to: (any HybridFileSystemEntrySpec), operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try entry(index).copy(to: to, operation: operation, options: options, onProgress: onProgress)
  }
  func copyFrom(
    index: Double, source: (any HybridFileSystemEntrySpec), operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try source.copy(to: entry(index), operation: operation, options: options, onProgress: onProgress)
  }
  func copyBetween(
    index: Double, to: (any HybridDirectoryListingSpec), destination: Double, operation: any HybridRequestOperationSpec,
    options: RelocationRequest?, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try entry(index).copy(to: to.resolve().entry(destination), operation: operation, options: options, onProgress: onProgress)
  }
  func moveTo(
    index: Double, to: (any HybridFileSystemEntrySpec), operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try entry(index).move(to: to, operation: operation, options: options, onProgress: onProgress)
  }
  func moveFrom(
    index: Double, source: (any HybridFileSystemEntrySpec), operation: any HybridRequestOperationSpec, options: RelocationRequest?,
    onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try source.move(to: entry(index), operation: operation, options: options, onProgress: onProgress)
  }
  func moveBetween(
    index: Double, to: (any HybridDirectoryListingSpec), destination: Double, operation: any HybridRequestOperationSpec,
    options: RelocationRequest?, onProgress: ((ByteProgress) -> Void)?
  ) throws -> Promise<Void> {
    try entry(index).move(to: to.resolve().entry(destination), operation: operation, options: options, onProgress: onProgress)
  }
}
