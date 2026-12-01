import Foundation
import NitroModules

/// Owns all registry I/O and saved-access pins on one queue. Live holders use ARC,
/// not this queue. No shared-state lock encloses bookmark/provider/storage work.
final class PickerAccessRegistry: @unchecked Sendable {
  static let shared = PickerAccessRegistry()
  private let queue = DispatchQueue(label: "nitro.picker.registry", qos: .userInitiated)
  private let storage = PickerRegistryStorage()
  private var state: PickerRegistryState?
  private var saved: [String: FileSystemAccessLease] = [:]

  private init() {
    queue.async {
      do {
        _ = try self.loaded()
        self.reapAbandoned()
      } catch {
        // The next explicit registry operation retries and reports storage errors.
        // No synchronous I/O or queue hop occurs while constructing the root.
      }
    }
  }

  func persist(_ target: FileSystemEntryTarget?, retaining locationOwner: FileSystemLocation?) -> Promise<String> {
    perform {
      guard let target else { throw FileSystemError(.invalidArgument, "persist expects a File or Directory from this library") }
      try FileSystemEntryAccess.verify(target.snapshot, isDirectory: target.isDirectory)
      let location: PickerRegistrationLocation
      if let sandbox = try FileSystemSandboxLocation.capture(target.url) {
        location = .sandbox(sandbox)
      } else {
        let root = target.snapshot.lease ?? FileSystemScopedRoots.shared.acquire(target.url, isDirectory: target.isDirectory)
        let relative = try FileSystemPath.relative(target.url, to: root.root)
        // Verify the newly created bookmark itself before committing a registration.
        // Matching IDs keep deferred release pending until BOTH balanced stops finish.
        let bookmark = try FileSystemBookmark.capture(root: root, relativePath: relative,
          entryIsDirectory: target.isDirectory,
          denied: "The provider did not establish durable security-scoped access")
        var next = try self.loaded()
        next.grants[root.id] = PickerGrantRecord(bookmark: bookmark, isDirectory: root.isDirectory,
          releasePending: !next.hasRegistrations(for: root.id))
        // Write release intent before attaching a new registration. A failure in
        // the next commit leaves a recoverable grant record, never a valid token.
        try self.commit(next)
        location = .grant(id: root.id, relativePath: relative)
        // Hold through the registration commit and any rollback; the saved pin is
        // installed only after the registration becomes durable.
        return try withExtendedLifetime(root) {
          let token = try self.register(PickerRegistrationRecord(isDirectory: target.isDirectory, location: location,
            basename: target.url.lastPathComponent), lease: root)
          locationOwner?.retain(root, at: target.url)
          return token
        }
      }
      return try self.register(PickerRegistrationRecord(isDirectory: target.isDirectory, location: location,
        basename: target.url.lastPathComponent), lease: nil)
    }
  }

  func restore(_ token: String) -> Promise<any HybridFileSystemEntrySpec> {
    perform {
      let id = try PickerToken.parse(token)
      let current = try self.loaded()
      guard let registration = current.registrations[id] else {
        throw FileSystemError(.notFound, "The picker registration does not exist")
      }
      let snapshot: FileSystemAccessSnapshot
      switch registration.location {
      case .sandbox(let location):
        snapshot = FileSystemAccessSnapshot(try location.resolve(isDirectory: registration.isDirectory))
      case .grant(let rootID, let relative):
        let root = try self.resolve(rootID)
        snapshot = root.at(try FileSystemPath.child(relative, of: root.url, isDirectory: registration.isDirectory))
      }
      // Verification failures keep both the registration and its grant record.
      try FileSystemEntryAccess.verify(snapshot, isDirectory: registration.isDirectory)
      if case .grant(let id, _) = registration.location {
        guard let lease = snapshot.lease, lease.hasAccess else {
          throw FileSystemError(.permissionDenied, "The saved provider access is no longer available")
        }
        self.saved[id] = lease
      }
      return FileSystemEntryAccess.makeEntry(snapshot, isDirectory: registration.isDirectory)
    }
  }

  func forget(_ token: String) -> Promise<Void> {
    perform {
      let id = try PickerToken.parse(token)
      var next = try self.loaded()
      guard let registration = next.registrations.removeValue(forKey: id) else { return }
      var releasedRoot: String?
      if case .grant(let root, _) = registration.location, !next.hasRegistrations(for: root) {
        next.grants[root]?.releasePending = true
        releasedRoot = root
      }
      // Invalidation and deferred-release obligation are a single durable update.
      try self.commit(next)
      if let releasedRoot { self.saved.removeValue(forKey: releasedRoot) }
      self.reapAbandoned()
    }
  }

  /// Token ids of the committed registrations (test seam).
  func tokens() -> Promise<[String]> {
    perform { try self.loaded().registrations.keys.map(PickerToken.encode).sorted() }
  }

  /// Returns stored descriptions without resolving bookmarks or querying sources.
  func listRegistrations() -> Promise<[PickerRegistration]> {
    perform {
      try self.loaded().registrations.sorted { $0.key < $1.key }.map { id, record in
        PickerRegistration(token: PickerToken.encode(id), basename: record.basename, isDirectory: record.isDirectory)
      }
    }
  }

  /// Runs a lease's balanced `stop` on the registry queue once its last owner is gone,
  /// then reaps the grant record it kept pending. The lease's deinit queues this
  /// synchronously, so any registry operation started after the last owner dropped
  /// (for example `PickerTestHooks.listRegistrations`) runs after the stop is counted.
  /// That FIFO order is the barrier the final-release Harness relies on.
  func scheduleRelease(_ id: String, stop: @escaping @Sendable () -> Void) {
    queue.async {
      stop()
      // Don't initialize storage for every unsaved workflow lease.
      guard self.state?.grants[id] != nil else { return }
      self.reapAbandoned()
    }
  }

  private func perform<T>(_ work: @escaping @Sendable () throws -> T) -> Promise<T> {
    Promise.parallel(queue) {
      defer {
        self.reapAbandoned()
        self.storage.removeAbandonedWrites()
      }
      do {
        return try work()
      } catch { throw FileSystemError.convert(error) }
    }
  }

  private func loaded() throws -> PickerRegistryState {
    if let state { return state }
    let current = try storage.load()
    state = current
    return current
  }

  private func commit(_ next: PickerRegistryState) throws {
    do {
      try PickerTestSeams.shared.registryCommitWillStart()
      try storage.save(next)
      state = next
    } catch {
      // A failed transaction never replaces the previous generation.
      state = nil
      throw error
    }
  }

  private func register(_ registration: PickerRegistrationRecord, lease: FileSystemAccessLease?) throws -> String {
    var next = try loaded()
    let id = UUID().uuidString.lowercased()
    next.registrations[id] = registration
    if let lease { next.grants[lease.id]?.releasePending = false }
    try commit(next)
    if let lease { saved[lease.id] = lease }
    return PickerToken.encode(id)
  }

  private func resolve(_ id: String) throws -> FileSystemAccessSnapshot {
    var current = try loaded()
    guard var record = current.grants[id] else {
      throw FileSystemError(.ioError, "The picker registration has no access record")
    }
    let (url, lease, isStale) = try FileSystemBookmark.resolve(record.bookmark, id: id, isDirectory: record.isDirectory)
    if isStale {
      record.bookmark = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
      current.grants[id] = record
      try commit(current)
    }
    return FileSystemAccessSnapshot(url, lease: lease)
  }

  private func reapAbandoned() {
    guard var next = state else { return }
    let abandoned = next.grants.keys.filter {
      !next.hasRegistrations(for: $0) && !FileSystemScopedRoots.shared.hasOutstandingAccess($0)
    }
    guard !abandoned.isEmpty else { return }
    for id in abandoned { next.grants.removeValue(forKey: id) }
    // iOS start/stop ownership dies with the process. After a crash there is no OS
    // persistent-grant revoke call: deleting the unused bookmark completes release.
    // Keep the old obligation if storage fails; retry on the next registry action.
    do { try commit(next) } catch { /* Durable release records remain for retry. */ }
  }
}
