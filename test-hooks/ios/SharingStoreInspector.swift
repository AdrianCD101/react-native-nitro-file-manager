import Foundation

/// Test-only reads and writes of the share cache in the exact on-disk format
/// `SharingStore` uses. Worker-only: every member performs file I/O.
enum SharingStoreInspector {
  static let seededName = "seeded.txt"
  static let seededText = "seeded share batch\n"

  static func list() throws -> [ShareBatchRecord] {
    let root = try SharingStore.root()
    let names = try FileManager.default.contentsOfDirectory(atPath: root.path)
    return try names.filter { UUID(uuidString: $0) != nil }.sorted().compactMap { name in
      try record(at: root.appendingPathComponent(name, isDirectory: true))
    }
  }

  /// `nil` when the batch vanished between listing and inspection. A worker may remove its
  /// own staging at any point during the reads below, so every read is guarded, not only
  /// the first.
  private static func record(at batch: URL) throws -> ShareBatchRecord? {
    do { return try readRecord(at: batch) } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return nil }
      throw failure
    }
  }

  private static func readRecord(at batch: URL) throws -> ShareBatchRecord {
    let attributes = try FileManager.default.attributesOfItem(atPath: batch.path)
    guard attributes[.type] as? FileAttributeType == .typeDirectory else {
      throw FileSystemError(.ioError, "Invalid share-cache entry")
    }
    let marker = batch.appendingPathComponent(SharingStore.marker)
    var state = ShareBatchState.unrecorded
    var expiresAt: Double?
    if FileManager.default.fileExists(atPath: marker.path) {
      switch try SharingLeaseRecord(rawValue: try String(contentsOf: marker, encoding: .utf8)) {
      case .preparing: state = .preparing
      case .armed: state = .armed
      case .expires(let seconds):
        state = .presented
        expiresAt = seconds * 1000
      }
    }
    let children = try FileManager.default.contentsOfDirectory(atPath: batch.path)
    let modified = (attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
    return ShareBatchRecord(id: batch.lastPathComponent, uri: batch.absoluteString, state: state,
      expiresAt: expiresAt, pinned: SharingCachePins.contains(batch.path),
      itemCount: Double(children.filter { Int($0) != nil }.count), modifiedAt: modified * 1000)
  }

  static func seed(_ state: ShareBatchState, expiresAt: Double?) throws -> String {
    let record: SharingLeaseRecord?
    switch (state, expiresAt) {
    case (.presented, .some(let milliseconds)) where milliseconds.isFinite: record = .expires(milliseconds / 1000)
    case (.presented, _): throw FileSystemError(.invalidArgument, "A presented batch needs a finite expiresAt")
    case (_, .some): throw FileSystemError(.invalidArgument, "Only a presented batch takes expiresAt")
    case (.preparing, nil): record = .preparing
    case (.armed, nil): record = .armed
    case (.unrecorded, nil): record = nil
    }
    let batch = try SharingStore.root().appendingPathComponent(UUID().uuidString, isDirectory: true)
    let item = batch.appendingPathComponent("0", isDirectory: true)
    try FileManager.default.createDirectory(at: item, withIntermediateDirectories: true)
    try Data(seededText.utf8).write(to: item.appendingPathComponent(seededName))
    if let record { try SharingStore.writeRecord(record, to: batch.appendingPathComponent(SharingStore.marker)) }
    return batch.lastPathComponent
  }

  static func sweep(now milliseconds: Double) throws {
    guard milliseconds.isFinite else { throw FileSystemError(.invalidArgument, "now must be finite") }
    try SharingStore.sweep(try SharingStore.root(), now: milliseconds / 1000, requireRunning: {})
  }
}
