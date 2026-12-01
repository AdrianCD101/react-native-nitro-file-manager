import Foundation

/// The current URL of an entry. Getters read it on the JS thread while a move or
/// rename replaces it from the I/O queue after success, so access is serialized.
/// Callers that start a second operation before awaiting the first see whichever
/// URL was current when their operation began; that ordering is the caller's job.
///
/// The location is its entry's holder: it keeps the entry's access lease until the
/// entry is collected or `releaseAccess()` gives the lease up for good.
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

  /// Persistence can establish a scope for an originally host-accessible URI.
  /// Attach it before delivering the token so an immediate forget cannot strand
  /// the original entry. Do not overwrite a concurrently relocated location.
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
    // A URI-created object can predate a later picker grant. Attach that live
    // owner when the object next does work, without any provider I/O here.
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
    // Clear permanently on location mutation, including a later move back to the
    // original URI. This is per-object provenance, not a filesystem metadata store.
    importedType = nil
    lock.unlock()
    withExtendedLifetime(previous) {}
  }

  /// Give this holder's lease up now (the entry's `dispose()`). Idempotent. The URL
  /// stays readable and no later work re-attaches a lease, so the entry is no longer a
  /// holder. Work that already captured a snapshot keeps that snapshot's lease until it
  /// finishes. The lease's balanced stop follows when its last owner lets go.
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
