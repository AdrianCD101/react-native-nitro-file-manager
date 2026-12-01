import Foundation

/// One batch, retained by preparation and by every advertised item provider.
/// Disk operations are worker-only. An armed record conservatively protects a
/// possible handoff across process death before the exact expiry is persisted.
final class SharingStore: @unchecked Sendable {
  let directory: URL
  /// The batch directory name, a UUID.
  var id: String { directory.lastPathComponent }
  private let sourcePins: [String]
  static let lifetime: TimeInterval = 24 * 60 * 60
  static let marker = ".lease"

  private init(directory: URL, sourcePins: [String]) {
    self.directory = directory
    self.sourcePins = sourcePins
  }

  static func create(sources: [URL], operation: HybridSharingOperation) throws -> SharingStore {
    let root = try Self.root()
    let sourcePins = sources.compactMap { source -> String? in
      let path = source.standardizedFileURL.resolvingSymlinksInPath().path
      let prefix = root.path + "/"
      guard path.hasPrefix(prefix), let first = path.dropFirst(prefix.count).split(separator: "/").first else { return nil }
      return root.appendingPathComponent(String(first)).path
    }
    let directory = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
    var acquired: [String] = []
    do {
      for path in sourcePins + [directory.path] { try SharingCachePins.retain(path); acquired.append(path) }
    } catch {
      acquired.forEach { SharingCachePins.release($0) }
      throw error
    }
    let store = SharingStore(directory: directory, sourcePins: sourcePins)
    do {
      try Self.sweep(root, now: Date().timeIntervalSince1970, requireRunning: operation.requireRunning)
      try operation.requireRunning()
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
      try store.writeRecord(.preparing)
      return store
    } catch {
      // Reserve the failure before cleanup; abort during a slow removal cannot
      // replace the original storage error. The outer request sees it settled.
      operation.fail(error) { try store.discard() }
      throw error
    }
  }

  deinit {
    sourcePins.forEach { SharingCachePins.release($0) }
    SharingCachePins.release(directory.path)
  }

  func makeDestination(name: String, index: Int) throws -> URL {
    let item = directory.appendingPathComponent(String(index), isDirectory: true)
    try FileManager.default.createDirectory(at: item, withIntermediateDirectories: false)
    return item.appendingPathComponent(name)
  }

  func arm() throws { try writeRecord(.armed) }

  func recordPresentation(at date: Date) throws {
    try writeRecord(.expires(date.timeIntervalSince1970 + Self.lifetime))
  }

  func discard() throws {
    try SharingFaultSeams.shared.cleanup { try removeBatch() }
  }

  private func removeBatch() throws {
    guard FileManager.default.fileExists(atPath: directory.path) else { return }
    do { try FileManager.default.removeItem(at: directory) } catch {
      var failure = FileSystemError.convert(error)
      do { try writeRecord(.preparing) } catch {
        failure = failure.appendingCleanupFailure(error, label: "record cleanup retry")
      }
      throw failure
    }
  }

  private func writeRecord(_ record: SharingLeaseRecord) throws {
    try Self.writeRecord(record, to: directory.appendingPathComponent(Self.marker))
  }

  static func writeRecord(_ record: SharingLeaseRecord, to url: URL) throws {
    try record.rawValue.write(to: url, atomically: true, encoding: .utf8)
  }

  static func root() throws -> URL {
    let cache = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let root = cache.resolvingSymlinksInPath().appendingPathComponent("nfm-sharing-v1", isDirectory: true)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    let attributes = try FileManager.default.attributesOfItem(atPath: root.path)
    guard attributes[.type] as? FileAttributeType == .typeDirectory else {
      throw FileSystemError(.ioError, "Share storage is not a directory")
    }
    return root
  }

  /// `now` is the retention clock in epoch seconds. Shares pass the wall clock;
  /// only `SharingTestHooks.sweep` injects another value.
  static func sweep(_ root: URL, now: TimeInterval, requireRunning: () throws -> Void) throws {
    try SharingFaultSeams.shared.sweepWillStart()
    for entry in try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
      try requireRunning()
      guard UUID(uuidString: entry.lastPathComponent) != nil, !SharingCachePins.contains(entry.path) else { continue }
      try sweepEntry(entry, now: now)
    }
  }

  private static func sweepEntry(_ entry: URL, now: TimeInterval) throws {
    guard let attributes = try attributesIfPresent(entry) else { return }
    guard attributes[.type] as? FileAttributeType == .typeDirectory else {
      throw FileSystemError(.ioError, "Invalid share-cache entry")
    }
    let record = entry.appendingPathComponent(marker)
    guard FileManager.default.fileExists(atPath: record.path) else {
      try removeEligible(entry)
      return
    }
    let lease = try SharingLeaseRecord(rawValue: try String(contentsOf: record, encoding: .utf8))
    try reconcile(lease, record: record, entry: entry, now: now)
  }

  /// `nil` when the entry vanished between listing and inspection.
  private static func attributesIfPresent(_ entry: URL) throws -> [FileAttributeKey: Any]? {
    do { return try FileManager.default.attributesOfItem(atPath: entry.path) } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return nil }
      throw failure
    }
  }

  private static func reconcile(_ lease: SharingLeaseRecord, record: URL, entry: URL, now: TimeInterval) throws {
    switch lease {
    case .preparing:
      try removeEligible(entry)
    case .armed:
      // Handoff may have happened before the crash. Start a fresh grace period.
      try writeRecord(.expires(now + lifetime), to: record)
    case .expires(let expires) where expires <= now:
      try removeEligible(entry)
    case .expires:
      break
    }
  }

  private static func removeEligible(_ entry: URL) throws {
    guard SharingCachePins.beginRemoval(entry.path) else { return }
    defer { SharingCachePins.endRemoval(entry.path) }
    do { try FileManager.default.removeItem(at: entry) } catch {
      let failure = FileSystemError.convert(error)
      if failure.code != .notFound { throw failure }
    }
  }
}
