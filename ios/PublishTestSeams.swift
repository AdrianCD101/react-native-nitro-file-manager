import Foundation

/// One-shot test inputs cross from the JS runtime to the copy worker under a small lock.
final class PublishTestSeams: @unchecked Sendable {
  static let shared = PublishTestSeams()
  private let lock = NSLock()
  private var missingKey: PublishHostKey?

  func scriptMissingKey(_ key: PublishHostKey) {
    lock.lock()
    missingKey = key
    lock.unlock()
  }

  func takeMissingKey() -> PublishHostKey? {
    lock.lock()
    defer { lock.unlock() }
    let key = missingKey
    missingKey = nil
    return key
  }

}
