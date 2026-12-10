import Foundation

/// Read on the JS thread and replaced from the I/O queue after a move, so access is locked. It
/// holds the entry's access lease until the entry is collected or `releaseAccess()` runs.
final class FileSystemLocation: @unchecked Sendable {
  private let lock = NSLock()
  private var value: FileSystemAccessSnapshot
  private var importedType: FileSystemImportedType?
  private var released = false

  init(_ url: URL) {
    value = FileSystemAccessSnapshot(url)
  }

  init(_ snapshot: FileSystemAccessSnapshot, importedType: FileSystemImportedType? = nil) {
    value = snapshot
    self.importedType = importedType
  }

  var fileType: (url: URL, imported: FileSystemImportedType?) {
    lock.lock()
    defer { lock.unlock() }
    return (value.url, importedType)
  }

  static func of(_ entry: any HybridFileSystemEntrySpec) -> FileSystemLocation? {
    if let file = entry as? HybridFile { return file.location }
    if let directory = entry as? HybridDirectory { return directory.location }
    return nil
  }

  /// Attached before the token is delivered, so an immediate forget cannot strand the entry. A
  /// concurrently relocated location is left alone.
  func retain(_ lease: FileSystemAccessLease, at url: URL) {
    lock.lock()
    if !released && value.url == url && value.lease == nil { value = FileSystemAccessSnapshot(url, lease: lease) }
    lock.unlock()
  }

  var url: URL {
    lock.lock()
    defer { lock.unlock() }
    return value.url
  }

  var snapshot: FileSystemAccessSnapshot { fileSnapshot.access }

  /// Capture access and import provenance together so a rename cannot mix two locations in info().
  var fileSnapshot: (access: FileSystemAccessSnapshot, imported: FileSystemImportedType?) {
    lock.lock()
    let current = value
    let imported = importedType
    let attachable = !released
    lock.unlock()
    guard current.lease == nil, attachable else { return (current, imported) }
    // A URI-made object can predate a picker grant: attach it on next use, with no provider I/O.
    let captured = FileSystemAccessSnapshot(current.url)
    guard captured.lease != nil else { return (current, imported) }
    lock.lock()
    if !released && value.url == current.url && value.lease == nil { value = captured }
    lock.unlock()
    return (captured, imported)
  }

  func replace(_ snapshot: FileSystemAccessSnapshot) {
    lock.lock()
    let previous = value
    // A move that finishes after `releaseAccess()` updates the URL but not the holder.
    value = released ? FileSystemAccessSnapshot(unleased: snapshot.url) : snapshot
    // Per-object provenance: cleared for good, even if a later move returns to the original URI.
    importedType = nil
    lock.unlock()
    withExtendedLifetime(previous) {}
  }

  /// The entry's `dispose()`; idempotent. No later work re-attaches a lease; work that captured a
  /// snapshot keeps its lease until it finishes.
  func releaseAccess() {
    lock.lock()
    let previous = value
    released = true
    value = FileSystemAccessSnapshot(unleased: previous.url)
    lock.unlock()
    // Drop the lease outside the lock: its deinit may queue the balanced stop.
    withExtendedLifetime(previous) {}
  }
}
