import CryptoKit
import Foundation

/// Application Support, out of backups: not purgeable mid-upload, and a restore would name a
/// transfer the new device never had. Readable after first unlock. Callers hold the uploads' lock.
enum BackgroundUploadStore {
  private static let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("nitro-file-manager", isDirectory: true)
  private static let folder = root.appendingPathComponent("background-uploads", isDirectory: true)
  private static let snapshotFolder = root.appendingPathComponent("background-upload-snapshots", isDirectory: true)
  private static let protection = FileProtectionType.completeUntilFirstUserAuthentication

  /// The app chooses the id, so a record's file is named by its digest, never by the id itself.
  private static func file(for id: String) -> URL {
    let digest = SHA256.hash(data: Data(id.utf8)).map { String(format: "%02x", $0) }.joined()
    return folder.appendingPathComponent(digest + ".json")
  }

  static func load(_ id: String) -> StoredBackgroundUpload? { read(file(for: id)) }

  static func save(_ record: StoredBackgroundUpload) throws {
    do {
      try ensureFolder(folder)
      try JSONEncoder().encode(record).write(
        to: file(for: record.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      throw FileSystemError.convert(error)
    }
  }

  static func delete(_ id: String) {
    try? FileManager.default.removeItem(at: file(for: id))
  }

  static func deleteAll() {
    files(in: folder).forEach { try? FileManager.default.removeItem(at: $0) }
  }

  /// Whether any record exists, without reading one.
  static var isEmpty: Bool { files(in: folder).isEmpty }

  static func all() -> [StoredBackgroundUpload] {
    files(in: folder).filter { $0.pathExtension == "json" }.compactMap(read).sorted { $0.id < $1.id }
  }

  static func snapshotFile(named name: String) -> URL {
    snapshotFolder.appendingPathComponent(name + ".body")
  }

  static func stagingFile(named name: String) throws -> URL {
    try ensureFolder(snapshotFolder)
    return snapshotFolder.appendingPathComponent(name + ".partial")
  }

  /// Gives a complete snapshot the protection class of the folder, whoever created the file.
  static func protect(_ snapshot: URL) {
    try? FileManager.default.setAttributes([.protectionKey: protection], ofItemAtPath: snapshot.path)
  }

  static func deleteSnapshot(named name: String) {
    try? FileManager.default.removeItem(at: snapshotFolder.appendingPathComponent(name + ".body"))
    try? FileManager.default.removeItem(at: snapshotFolder.appendingPathComponent(name + ".partial"))
  }

  /// An orphan's process ended between deleting record and snapshot, or its record is unreadable.
  static func deleteOrphanSnapshots() {
    let named = Set(all().map(\.snapshotName))
    for file in files(in: snapshotFolder) where !named.contains(file.deletingPathExtension().lastPathComponent) {
      try? FileManager.default.removeItem(at: file)
    }
  }

  static func deleteAllSnapshots() {
    files(in: snapshotFolder).forEach { try? FileManager.default.removeItem(at: $0) }
  }

  static var snapshotCount: Int { files(in: snapshotFolder).count }

  private static func ensureFolder(_ url: URL) throws {
    guard !FileManager.default.fileExists(atPath: url.path) else { return }
    try FileManager.default.createDirectory(
      at: url, withIntermediateDirectories: true, attributes: [.protectionKey: protection])
    try url.setFileSystemExcludedFromBackup(true)
  }

  private static func files(in folder: URL) -> [URL] {
    (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
  }

  /// A record that cannot be read is skipped: nothing can attach to it, and a start may reuse its id.
  private static func read(_ file: URL) -> StoredBackgroundUpload? {
    guard let data = try? Data(contentsOf: file),
      let record = try? JSONDecoder().decode(StoredBackgroundUpload.self, from: data),
      record.v == StoredBackgroundUpload.currentVersion else { return nil }
    return record
  }
}
