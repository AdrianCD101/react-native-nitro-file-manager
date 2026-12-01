import CryptoKit
import Foundation

/// One JSON file per background download whose outcome has not reached JS, in the app's
/// Application Support folder and out of backups: a restored record would name a transfer the
/// new device never had. Records are readable once the device was first unlocked, so a launch
/// for a finished transfer can read them while the device is locked. A record is replaced
/// atomically. Callers hold `BackgroundDownloads`' lock; nothing here runs on the JS or main
/// thread.
enum BackgroundDownloadStore {
  private static let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("nitro-file-manager/background-downloads", isDirectory: true)
  private static let protection = FileProtectionType.completeUntilFirstUserAuthentication

  /// The app chooses the id, so the file is named by its digest, never by the id itself.
  private static func file(for id: String) -> URL {
    let digest = SHA256.hash(data: Data(id.utf8)).map { String(format: "%02x", $0) }.joined()
    return folder.appendingPathComponent(digest + ".json")
  }

  static func load(_ id: String) -> StoredBackgroundDownload? { read(file(for: id)) }

  static func save(_ record: StoredBackgroundDownload) throws {
    do {
      if !FileManager.default.fileExists(atPath: folder.path) {
        try FileManager.default.createDirectory(
          at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: protection])
        try folder.setFileSystemExcludedFromBackup(true)
      }
      try JSONEncoder().encode(record).write(
        to: file(for: record.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      throw FileSystemError.convert(error)
    }
  }

  static func delete(_ id: String) {
    try? FileManager.default.removeItem(at: file(for: id))
  }

  /// Removes every record, readable or not.
  static func deleteAll() {
    files().forEach { try? FileManager.default.removeItem(at: $0) }
  }

  /// Whether any record exists, without reading one.
  static var isEmpty: Bool { files().isEmpty }

  /// Every readable record, ordered by id.
  static func all() -> [StoredBackgroundDownload] {
    files().compactMap(read).sorted { $0.id < $1.id }
  }

  private static func files() -> [URL] {
    let entries = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
    return entries.filter { $0.pathExtension == "json" }
  }

  /// A record that cannot be read is skipped: nothing can attach to it, and a start may reuse its id.
  private static func read(_ file: URL) -> StoredBackgroundDownload? {
    guard let data = try? Data(contentsOf: file),
      let record = try? JSONDecoder().decode(StoredBackgroundDownload.self, from: data),
      record.v == StoredBackgroundDownload.currentVersion else { return nil }
    return record
  }
}
