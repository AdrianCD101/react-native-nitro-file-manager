import Darwin
import Foundation

/// Queue-confined, app-private durable store. A complete generation contains
/// separate registration and grant maps, making invalidation + release intent one
/// atomic mutation. An interrupted temporary write never replaces the prior state.
final class PickerRegistryStorage {
  private let directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("NitroFileManager/Picker-v2", isDirectory: true)
  private var file: URL { directory.appendingPathComponent("registry.json") }

  func load() throws -> PickerRegistryState {
    defer { removeAbandonedWrites() }
    do {
      let state = try JSONDecoder().decode(PickerRegistryState.self, from: Data(contentsOf: file))
      guard state.version == 2 else { throw FileSystemError(.ioError, "Unsupported picker registry version") }
      return state
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .notFound { return PickerRegistryState() }
      if error is DecodingError { throw FileSystemError(.ioError, "The picker registry is corrupt") }
      throw failure
    }
  }

  /// The registry has one writer queue. Outside save(), matching temporary files
  /// are interrupted/failed generations, never another active mutation or a source.
  func removeAbandonedWrites() {
    guard let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else { return }
    for file in files {
      let name = file.lastPathComponent
      guard name.hasPrefix("write-") else { continue }
      let id = String(name.dropFirst(6))
      if UUID(uuidString: id)?.uuidString.lowercased() == id { try? FileManager.default.removeItem(at: file) }
    }
  }

  func save(_ state: PickerRegistryState) throws {
    let data = try JSONEncoder().encode(state)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700, .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    // Set on every save: a restore from backup recreates the directory without the flag.
    try directory.setFileSystemExcludedFromBackup(true)
    let temporary = directory.appendingPathComponent("write-" + UUID().uuidString.lowercased())
    let descriptor = Darwin.open(temporary.path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, mode_t(0o600))
    guard descriptor >= 0 else { throw FileSystemError.posix("Create picker registry transaction") }
    var closed = false
    var interrupted = false
    defer {
      if !closed { Darwin.close(descriptor) }
      // An orphan here contains no committed registrations and no unique grant
      // obligations. The old generation remains authoritative until rename.
      if !interrupted { try? FileManager.default.removeItem(at: temporary) }
    }
    try data.withUnsafeBytes { bytes in
      var offset = 0
      while offset < bytes.count {
        let count = Darwin.write(descriptor, bytes.baseAddress!.advanced(by: offset), bytes.count - offset)
        if count < 0 && errno == EINTR { continue }
        guard count > 0 else { throw FileSystemError.posix("Write picker registry") }
        offset += count
      }
    }
    guard fsync(descriptor) == 0 else { throw FileSystemError.posix("Synchronize picker registry") }
    closed = true
    guard Darwin.close(descriptor) == 0 else { throw FileSystemError.posix("Close picker registry") }
    if PickerTestSeams.shared.registryWriteInterrupted() {
      // Test seam: stand in for a crash before the rename. The finished temporary
      // generation stays on disk, as it would after process death, and is never read.
      interrupted = true
      throw FileSystemError(.ioError, "Injected picker registry write interruption (PickerTestHooks)")
    }
    // This is the last fallible action. Once rename succeeds the whole generation
    // is committed, including through process death. Never report a failed persist
    // after making its registration visible because of a post-commit operation.
    guard Darwin.rename(temporary.path, file.path) == 0 else { throw FileSystemError.posix("Commit picker registry") }
  }
}
