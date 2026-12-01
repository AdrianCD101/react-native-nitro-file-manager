import Foundation

/// One balanced, process-local security-scope acquisition shared by saved and live
/// owners. A successful start belongs to us, never to the host's separate starts.
final class FileSystemAccessLease: @unchecked Sendable {
  let id: String
  private let accessURL: URL
  private let lock = NSLock()
  private var currentRoot: URL
  private var verifiedAccess: FileSystemAccessLease?
  let isDirectory: Bool
  let started: Bool
  /// The test counter epoch of a successful start; nil when this lease did not start scope.
  private let grantEpoch: Int?

  init(root: URL, isDirectory: Bool, id: String = UUID().uuidString.lowercased()) {
    self.id = id
    accessURL = root
    currentRoot = root
    self.isDirectory = isDirectory
    FileSystemScopedRoots.shared.started(id)
    started = root.startAccessingSecurityScopedResource()
    grantEpoch = started ? PickerTestSeams.shared.grantAcquired() : nil
  }

  var root: URL {
    lock.lock()
    defer { lock.unlock() }
    return currentRoot
  }

  var hasAccess: Bool {
    if started { return true }
    lock.lock()
    let verified = verifiedAccess != nil
    lock.unlock()
    return verified
  }

  /// A host-accessible URL may not itself carry scope. If persistence resolves a
  /// usable scoped bookmark, share that acquisition with the original live owner
  /// as well as its saved registration. Never stop the host's own acquisition.
  func adoptVerifiedAccess(_ lease: FileSystemAccessLease) {
    guard !started, lease !== self, lease.started else { return }
    lock.lock()
    if verifiedAccess == nil { verifiedAccess = lease }
    lock.unlock()
  }

  /// Called only after a successful move of the granted root itself. The original
  /// URL still owns the start/stop pair; new URI-created descendants match here.
  func relocateRoot(from source: URL, to destination: URL) {
    lock.lock()
    if FileSystemPath.key(currentRoot) == FileSystemPath.key(source) { currentRoot = destination }
    lock.unlock()
  }

  func contains(_ url: URL) -> Bool {
    let base = FileSystemPath.key(root)
    let path = FileSystemPath.key(url)
    return path == base || (isDirectory && path.hasPrefix(base + "/"))
  }

  /// The balanced stop is queued on the registry queue, never run here: ARC may drop
  /// the last owner on the JS thread or inside registry work.
  deinit {
    let root = accessURL
    let started = started
    let grantEpoch = grantEpoch
    let id = id
    PickerAccessRegistry.shared.scheduleRelease(id) {
      if started {
        root.stopAccessingSecurityScopedResource()
        if let grantEpoch { PickerTestSeams.shared.grantReleased(acquiredIn: grantEpoch) }
      }
      FileSystemScopedRoots.shared.recordRelease(of: id)
    }
  }
}
