import Foundation

/// Weak process-wide index, shared across React runtime reloads. The lock guards
/// only index snapshots; security-scope and provider calls always happen outside it.
final class FileSystemScopedRoots: @unchecked Sendable {
  static let shared = FileSystemScopedRoots()
  private let lock = NSLock()
  private var roots: [String: WeakBox<FileSystemAccessLease>] = [:]
  /// IDs remain here while a balanced stop is queued, even after the weak value
  /// disappears. Deferred registry records cannot be removed before that stop.
  private var outstanding: [String: Int] = [:]

  func lease(containing url: URL) -> FileSystemAccessLease? {
    lock.lock()
    let live = roots.values.compactMap { $0.value }
    lock.unlock()
    let matching = live.filter { $0.contains(url) }
    let acquired = matching.filter { $0.hasAccess }
    // A borrowed/ineffective exact URL must not hide an acquired directory grant.
    return (acquired.isEmpty ? matching : acquired)
      .max { FileSystemPath.key($0.root).count < FileSystemPath.key($1.root).count }
  }

  func hasOutstandingAccess(_ id: String) -> Bool {
    lock.lock()
    let result = outstanding[id, default: 0] > 0
    lock.unlock()
    return result
  }

  func recordRelease(of id: String) {
    lock.lock()
    let count = outstanding[id, default: 0] - 1
    if count <= 0 {
      outstanding.removeValue(forKey: id)
      if roots[id]?.value == nil { roots.removeValue(forKey: id) }
    } else { outstanding[id] = count }
    lock.unlock()
  }

  func started(_ id: String) {
    lock.lock()
    outstanding[id, default: 0] += 1
    lock.unlock()
  }

  func lease(id: String) -> FileSystemAccessLease? {
    lock.lock()
    let result = roots[id]?.value
    lock.unlock()
    return result
  }

  /// Called on a worker queue with the actual URL returned by UIKit/bookmark resolution.
  func acquire(_ url: URL, isDirectory: Bool, id: String? = nil) -> FileSystemAccessLease {
    if let id, let existing = lease(id: id), existing.hasAccess,
      FileSystemPath.key(existing.root) == FileSystemPath.key(url) { return existing }
    if id == nil, let existing = lease(containing: url), existing.hasAccess { return existing }
    let candidate = FileSystemAccessLease(
      root: url, isDirectory: isDirectory, id: id ?? UUID().uuidString.lowercased())
    lock.lock()
    let existing: FileSystemAccessLease?
    if id != nil {
      let previous = roots[candidate.id]?.value
      if let previous, previous.hasAccess, FileSystemPath.key(previous.root) == FileSystemPath.key(url) {
        existing = previous
      } else {
        // A bookmark resolving at another path supplies a NEW scoped URL. Start
        // that acquisition instead of relabelling a previous source-only scope.
        // Old holders retain the old lease and its balanced stop independently.
        existing = nil
      }
    } else {
      existing = roots.values.compactMap { $0.value }.filter { $0.hasAccess && $0.contains(url) }
        .max { FileSystemPath.key($0.root).count < FileSystemPath.key($1.root).count }
    }
    roots = roots.filter { $0.value.value != nil }
    if existing == nil {
      roots[candidate.id] = WeakBox(candidate)
    }
    lock.unlock()
    return existing ?? candidate
  }
}
