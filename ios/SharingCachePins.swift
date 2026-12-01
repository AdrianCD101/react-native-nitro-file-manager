import Foundation

/// Store mutation runs on workers, while item-provider callbacks can run on any
/// queue. This registry only locks reference counts, never filesystem operations.
enum SharingCachePins {
  private static let lock = NSLock()
  private static var paths: [String: Int] = [:]
  private static var removing = Set<String>()

  static func retain(_ path: String) throws {
    lock.lock()
    defer { lock.unlock() }
    guard !removing.contains(path) else { throw FileSystemError(.notFound, "The share-cache source is being removed") }
    paths[path, default: 0] += 1
  }

  static func release(_ path: String) {
    lock.lock()
    if let count = paths[path], count > 1 { paths[path] = count - 1 }
    else { paths.removeValue(forKey: path) }
    lock.unlock()
  }

  static func contains(_ path: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return paths[path] != nil || removing.contains(path)
  }

  static func beginRemoval(_ path: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard paths[path] == nil, !removing.contains(path) else { return false }
    removing.insert(path)
    return true
  }

  static func endRemoval(_ path: String) {
    lock.lock()
    removing.remove(path)
    lock.unlock()
  }
}
