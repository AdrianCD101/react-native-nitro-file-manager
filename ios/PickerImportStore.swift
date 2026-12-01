import Darwin
import Foundation

/// Request ownership is process-wide, including across React reloads. The staging
/// index lock never encloses filesystem I/O. Active requests stay registered until
/// their worker has finished cleanup, even after cancellation rejects JavaScript.
final class PickerImportStore: @unchecked Sendable {
  static let shared = PickerImportStore()
  private let lock = NSLock()
  private var active: Set<String> = []
  let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("NitroFileManagerPicker", isDirectory: true)
  var staging: URL { base.appendingPathComponent("staging", isDirectory: true) }
  var published: URL { base.appendingPathComponent("imports", isDirectory: true) }

  func begin(_ id: String) throws -> URL {
    lock.lock()
    let inserted = active.insert(id).inserted
    lock.unlock()
    guard inserted else { throw FileSystemError(.alreadyExists, "The picker import ID is already active") }
    do {
      try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
      try FileManager.default.createDirectory(at: published, withIntermediateDirectories: true,
        attributes: [.posixPermissions: 0o700])
      sweep()
      sweepEmptyImports()
      let directory = staging.appendingPathComponent(id, isDirectory: true)
      guard mkdir(directory.path, mode_t(0o700)) == 0 else {
        throw FileSystemError.posix("Create picker staging directory")
      }
      return directory
    } catch {
      end(id)
      throw error
    }
  }

  func end(_ id: String) {
    lock.lock()
    active.remove(id)
    lock.unlock()
  }

  private func sweep() {
    guard let abandoned = try? FileManager.default.contentsOfDirectory(at: staging,
      includingPropertiesForKeys: nil) else { return }
    for directory in abandoned {
      let id = directory.lastPathComponent
      guard Self.isID(id) else { continue }
      lock.lock()
      let inUse = active.contains(id)
      lock.unlock()
      // IDs are never reused. A request registers BEFORE its directory exists,
      // so an enumerated abandoned ID cannot subsequently become active.
      if !inUse { try? FileManager.default.removeItem(at: directory) }
    }
  }

  /// The library owns empty published folders (ADR-0007). After a caller deletes a copy, a
  /// later import removes its empty `<request-id>/<child-id>/` folder, then the request
  /// folder once nothing is left in it. Only names this store publishes are considered,
  /// and the only removal is `unlinkat(AT_REMOVEDIR)` under a descriptor opened without
  /// following symlinks: a non-empty folder, a file, a symlink and anything outside
  /// `published` stay. A concurrent import publishes complete folders with one rename,
  /// and a racing sweep's removal shows up as ENOENT. Best effort, like `sweep()`.
  private func sweepEmptyImports() {
    guard let root = try? FileSystemDirectIO.openDirectory(published) else { return }
    defer { try? root.close() }
    guard let requests = try? FileSystemDirectoryIO.childNames(of: root) else { return }
    for request in requests where Self.isID(request) {
      // Fails for a symlink or a non-directory, which are left alone.
      guard let folder = try? FileSystemDirectoryIO.openDirectory(in: root, named: request) else { continue }
      for child in (try? FileSystemDirectoryIO.childNames(of: folder)) ?? [] where Self.isID(child) {
        _ = unlinkat(folder.rawValue, child, AT_REMOVEDIR)
      }
      try? folder.close()
      _ = unlinkat(root.rawValue, request, AT_REMOVEDIR)
    }
  }

  /// Request and child folders are named by lowercase UUIDs, never reused.
  private static func isID(_ name: String) -> Bool {
    UUID(uuidString: name)?.uuidString.lowercased() == name
  }
}
