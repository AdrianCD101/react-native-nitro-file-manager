import Darwin
import Foundation
import NitroModules

/// JS calls come on the JS thread, vnode events on `queue` (which owns flags, timer, snapshot);
/// `lock` guards `active` and `listeners`. Handlers never retain `self`, so `deinit` cancels.
final class HybridFileSystemWatcher: HybridFileSystemWatcherSpec {
  /// Kernel cost of one descriptor and its kqueue entry, so a forgotten watcher is collected.
  private static let watcherMemorySize = 8 * 1024
  private static let defaultDebounce: TimeInterval = 0.1

  private let url: URL
  private let isWatchingDirectory: Bool
  /// `nil` delivers every event as it arrives.
  private let debounce: TimeInterval?
  private let allowedTypes: Set<WatchEventType>?
  private let queue = DispatchQueue(label: "nitrofilemanager.watcher")
  private let source: DispatchSourceFileSystemObject

  private let lock = NSLock()
  private var active = true
  private var listeners: [Int: (WatchChange) -> Void] = [:]
  private var nextListenerId = 0

  // Owned by `queue`.
  private var pendingFlags: DispatchSource.FileSystemEvent = []
  private var pendingFlush: DispatchWorkItem?
  private var snapshot = DirectorySnapshot.empty

  /// Throws `notFound`, `permissionDenied` or a kind mismatch before retaining any resource.
  init(access: FileSystemAccessSnapshot, isDirectory: Bool, options: WatchOptions?) throws {
    let url = access.url
    let descriptor = try access.withAccess { url -> Int32 in
      let value = open(url.path, O_EVTONLY | O_NOFOLLOW | O_CLOEXEC)
      guard value >= 0 else { throw FileSystemError.posix("Watch") }
      return value
    }
    do {
      var info = stat()
      guard fstat(descriptor, &info) == 0 else { throw FileSystemError.posix("Watch") }
      if isDirectory {
        try FileSystemDirectoryIO.requireDirectory(info)
        snapshot = try DirectorySnapshot(contentsOf: url)
      } else {
        try FileSystemFileIO.requireRegular(info)
      }
    } catch {
      close(descriptor)
      throw error
    }

    self.url = url
    isWatchingDirectory = isDirectory
    if let milliseconds = options?.debounceMs, milliseconds <= 0 {
      debounce = nil
    } else {
      debounce = options?.debounceMs.map { $0 / 1000 } ?? Self.defaultDebounce
    }
    allowedTypes = options?.events.map(Set.init)
    source = DispatchSource.makeFileSystemObjectSource(
      fileDescriptor: descriptor,
      eventMask: [.write, .extend, .delete, .rename, .revoke],
      queue: queue
    )
    super.init()

    source.setEventHandler { [weak self] in
      guard let self else { return }
      self.handle(self.source.data)
    }
    // The source keeps access through its last event and the close, even after stop or deinit.
    source.setCancelHandler {
      withExtendedLifetime(access) { _ = close(descriptor) }
    }
    source.activate()
  }

  deinit {
    source.cancel()
  }

  // MARK: JS entry points

  var isActive: Bool {
    lock.lock()
    defer { lock.unlock() }
    return active
  }

  var memorySize: Int { isActive ? Self.watcherMemorySize : 0 }

  func stop() throws {
    deactivate()
  }

  func addOnChangeListener(listener: @escaping (WatchChange) -> Void) throws -> WatcherListenerSubscription {
    lock.lock()
    guard active else {
      lock.unlock()
      return WatcherListenerSubscription(remove: {})
    }
    let id = nextListenerId
    nextListenerId += 1
    listeners[id] = listener
    lock.unlock()
    return WatcherListenerSubscription(remove: { [weak self] in
      guard let self else { return }
      self.lock.lock()
      self.listeners.removeValue(forKey: id)
      self.lock.unlock()
    })
  }

  // MARK: Lifecycle shared by both sides

  /// Idempotent; the pending flush is cleared on the queue, which owns it.
  private func deactivate() {
    lock.lock()
    let wasActive = active
    active = false
    listeners.removeAll()
    lock.unlock()
    guard wasActive else { return }
    queue.async { [weak self] in
      self?.pendingFlush?.cancel()
      self?.pendingFlush = nil
    }
    source.cancel()
  }

  // MARK: Queue

  private func handle(_ flags: DispatchSource.FileSystemEvent) {
    guard isActive else { return }
    if flags.contains(.delete) || flags.contains(.revoke) {
      // Children vanish before their directory does; report them first.
      pendingFlags.formUnion(flags)
      flush(relistingAs: .empty)
      emit(type: .deleted, uri: url.absoluteString, isDirectory: isWatchingDirectory)
      deactivate()
      return
    }
    if flags.contains(.rename) {
      // The old path no longer lists anything meaningful; drop what was pending.
      pendingFlush?.cancel()
      pendingFlush = nil
      pendingFlags = []
      emit(type: .renamed, uri: url.absoluteString, isDirectory: isWatchingDirectory)
      deactivate()
      return
    }

    pendingFlags.formUnion(flags)
    guard let debounce else {
      flush(relistingAs: nil)
      return
    }
    pendingFlush?.cancel()
    let item = DispatchWorkItem { [weak self] in self?.flush(relistingAs: nil) }
    pendingFlush = item
    queue.asyncAfter(deadline: .now() + debounce, execute: item)
  }

  /// A vnode event with no listing change reports the directory itself as modified.
  private func flush(relistingAs known: DirectorySnapshot?) {
    pendingFlush = nil
    let flags = pendingFlags
    pendingFlags = []
    guard !flags.isEmpty, isActive else { return }
    guard isWatchingDirectory else {
      emit(type: .modified, uri: url.absoluteString, isDirectory: false)
      return
    }
    guard let current = known ?? (try? DirectorySnapshot(contentsOf: url)) else {
      emit(type: .modified, uri: url.absoluteString, isDirectory: true)
      return
    }
    let diff = snapshot.diff(to: current)
    snapshot = current
    if diff.isEmpty {
      emit(type: .modified, uri: url.absoluteString, isDirectory: true)
      return
    }
    for change in diff.deleted {
      emitChild(type: .deleted, change)
    }
    for change in diff.created {
      emitChild(type: .created, change)
    }
  }

  private func emitChild(type: WatchEventType, _ change: DirectorySnapshotChange) {
    guard let child = try? url.fileSystemChild(change.name, isDirectory: change.isDirectory) else { return }
    emit(type: type, uri: child.absoluteString, isDirectory: change.isDirectory)
  }

  private func emit(type: WatchEventType, uri: String, isDirectory: Bool) {
    if let allowedTypes, !allowedTypes.contains(type) { return }
    lock.lock()
    let targets = Array(listeners.values)
    lock.unlock()
    let change = WatchChange(type: type, uri: uri, isDirectory: isDirectory, newUri: nil, newIsDirectory: nil)
    targets.forEach { $0(change) }
  }
}
