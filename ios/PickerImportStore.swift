import Darwin
import Foundation

/// Process-wide, across React reloads; the index lock never encloses I/O. A request stays active
/// until its worker finishes cleanup, even after cancellation rejects JS.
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
      // IDs are never reused and register before their folder exists, so this one stays unused.
      if !inUse { try? FileManager.default.removeItem(at: directory) }
    }
  }

  /// Empty published folders are the library's (ADR-0007). Only `unlinkat(AT_REMOVEDIR)` under a
  /// no-follow descriptor removes, so non-empty folders, files and symlinks stay; best effort.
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
