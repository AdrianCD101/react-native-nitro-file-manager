import Foundation
import NitroModules
import UIKit

/// ADR-0036. The lock guards records, live uploads and the session; promises settle outside it.
/// Record, then snapshot, then task; a task carries its start, so it never reaches a reused id.
final class BackgroundUploads: @unchecked Sendable {
  static let shared = BackgroundUploads()

  private let lock = NSLock()
  private let worker = DispatchQueue(label: "nitro.network.background-uploads", qos: .utility)
  private let sender = DispatchQueue(label: "nitro.network.background-uploads.sender", qos: .utility)
  private var live: [String: BackgroundUpload] = [:]
  private var session: BackgroundUploadSession?
  private var isReady = false
  private var readyWork: [() -> Void] = []
  private var eventHandlers: [() -> Void] = []

  private init() {}

  var isSupported: Bool { !BackgroundUploadSeams.unsupported }

  // MARK: Requests

  /// Connects only when a record or snapshot exists, to store outcomes and remake snapshots.
  func wake() {
    worker.async {
      BackgroundSessionEvents.register()
      if !BackgroundUploadStore.isEmpty || BackgroundUploadStore.snapshotCount > 0 { self.whenReady {} }
    }
  }

  func start(
    _ draft: StoredBackgroundUpload, source: FileSystemAccessSnapshot, operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Void)?, lifetime: NetworkRuntimeLifetime
  ) -> Promise<BackgroundUploadResult> {
    let promise = Promise<BackgroundUploadResult>()
    let waiter = BackgroundUploadWaiter(
      promise: promise, operation: operation, onProgress: onProgress, lifetime: lifetime)
    // UIKit's scene state is main-thread only; this is the request's one hop there.
    DispatchQueue.main.async {
      let isForeground = !BackgroundDownloadSeams.backgroundSimulated
        && UIApplication.shared.hasFileSystemForegroundScene
      self.worker.async {
        guard isForeground else {
          promise.reject(withError: FileSystemError(
            .notForeground, "The app must be in the foreground; wait for AppState 'active'"))
          return
        }
        self.whenReady { self.begin(draft, source: source, waiter: waiter) }
      }
    }
    return promise
  }

  func pending() -> Promise<[BackgroundUploadRecord]> {
    let promise = Promise<[BackgroundUploadRecord]>()
    worker.async {
      guard self.isSupported, !BackgroundUploadStore.isEmpty else {
        promise.resolve(withResult: [])
        return
      }
      self.whenReady {
        self.lock.lock()
        let records = BackgroundUploadStore.all().map(\.record)
        self.lock.unlock()
        promise.resolve(withResult: records)
      }
    }
    return promise
  }

  func attach(
    to id: String, operation: HybridTransferOperation, onProgress: ((ByteProgress) -> Void)?,
    lifetime: NetworkRuntimeLifetime
  ) -> Promise<BackgroundUploadResult> {
    let promise = Promise<BackgroundUploadResult>()
    let waiter = BackgroundUploadWaiter(
      promise: promise, operation: operation, onProgress: onProgress, lifetime: lifetime)
    worker.async {
      guard self.isSupported, BackgroundUploadStore.load(id) != nil else {
        promise.reject(withError: Self.noRecord(id))
        return
      }
      self.whenReady { self.join(id, waiter: waiter) }
    }
    return promise
  }

  private func begin(_ draft: StoredBackgroundUpload, source: FileSystemAccessSnapshot, waiter: BackgroundUploadWaiter) {
    do {
      try waiter.operation.begin()
      let upload = try register(draft, source: source, waiter: waiter)
      watchCancel(of: waiter.operation, for: draft.id)
      sender.async { self.writeSnapshot(of: upload) }
    } catch {
      waiter.promise.reject(withError: FileSystemError.convert(error))
    }
  }

  private func register(
    _ draft: StoredBackgroundUpload, source: FileSystemAccessSnapshot, waiter: BackgroundUploadWaiter
  ) throws -> BackgroundUpload {
    lock.lock()
    defer { lock.unlock() }
    guard live[draft.id] == nil, BackgroundUploadStore.load(draft.id) == nil else {
      throw FileSystemError(
        .alreadyExists, "A background upload with the id '\(draft.id)' still has a record; attach to it first")
    }
    try BackgroundUploadStore.save(draft)
    let upload = makeUpload(for: draft)
    upload.source = source
    upload.isPreparing = true
    upload.waiters.append(waiter)
    live[draft.id] = upload
    return upload
  }

  private func join(_ id: String, waiter: BackgroundUploadWaiter) {
    lock.lock()
    guard let record = BackgroundUploadStore.load(id) else {
      lock.unlock()
      waiter.promise.reject(withError: Self.noRecord(id))
      return
    }
    guard record.state == .active else {
      BackgroundUploadStore.delete(id)
      lock.unlock()
      deliver(record, to: waiter)
      return
    }
    liveUpload(id)?.waiters.append(waiter)
    lock.unlock()
    watchCancel(of: waiter.operation, for: id)
  }

  private func deliver(_ record: StoredBackgroundUpload, to waiter: BackgroundUploadWaiter) {
    if record.state == .completed {
      waiter.promise.resolve(withResult: record.result)
    } else {
      waiter.promise.reject(withError: record.storedError)
    }
  }

  // MARK: Cancel

  /// Runs at once for an operation already cancelled.
  private func watchCancel(of operation: HybridTransferOperation, for id: String) {
    operation.onCancel { [weak self] in
      self?.worker.async { self?.endEarly(id) }
    }
  }

  /// A reply wins (ADR-0001); a winning cancel ends the upload first, in case the process dies.
  private func endEarly(_ id: String) {
    lock.lock()
    guard let upload = live[id], upload.arbiter.cancelIfActive() else {
      lock.unlock()
      return
    }
    lock.unlock()
    cancelled(upload)
  }

  // MARK: The snapshot and each attempt, on the sender queue

  private func writeSnapshot(of upload: BackgroundUpload) {
    guard let record = activeRecord(upload.id) else { return }
    do {
      lock.lock()
      let given = upload.source
      lock.unlock()
      let source = try given ?? record.sourceSnapshot()
      let written = try BackgroundUploadSnapshot.write(record, from: source, beforeRead: upload.arbiter.requireActive)
      guard try snapshotted(upload, written) else { return }
      send(upload, record: written)
    } catch {
      endPreparing(upload)
      if upload.arbiter.isCancelled {
        cancelled(upload)
      } else {
        failed(upload, FileSystemError.convert(error))
      }
    }
  }

  /// False, deleting the snapshot, when the upload ended meanwhile.
  private func snapshotted(_ upload: BackgroundUpload, _ written: StoredBackgroundUpload) throws -> Bool {
    lock.lock()
    defer { lock.unlock() }
    upload.source = nil
    guard live[upload.id] === upload, let stored = BackgroundUploadStore.load(upload.id), stored.state == .active else {
      BackgroundUploadStore.deleteSnapshot(named: written.snapshotName)
      return false
    }
    var record = written
    record.mostSent = stored.mostSent
    try BackgroundUploadStore.save(record)
    return true
  }

  /// The first progress update comes before the task starts; a test hold parks between the two.
  private func send(_ upload: BackgroundUpload, record: StoredBackgroundUpload) {
    let request: URLRequest
    do {
      request = try record.makeRequest()
    } catch {
      endPreparing(upload)
      failed(upload, FileSystemError.convert(error))
      return
    }
    let snapshot = BackgroundUploadStore.snapshotFile(named: record.snapshotName)
    lock.lock()
    guard live[upload.id] === upload else {
      lock.unlock()
      return
    }
    guard !upload.arbiter.isCancelled else {
      upload.isPreparing = false
      lock.unlock()
      cancelled(upload)
      return
    }
    let task = session?.makeTask(with: request, fromFile: snapshot, description: Self.description(of: upload))
    let held = heldCount(of: upload)
    upload.task = task
    upload.isPreparing = false
    upload.totalBytes = record.snapshotSize
    upload.lastSent = 0
    upload.progress = makeReporter(for: upload.id, total: record.snapshotSize)
    let progress = upload.progress
    lock.unlock()
    // The attempt this one replaces gives its last count first, so progress visibly falls back.
    if let held { broadcast(held, for: upload.id) }
    guard let task else {
      failed(upload, FileSystemError(.unknown, "The upload could not be started"))
      return
    }
    progress.update(done: 0)
    do {
      try FirstStepHoldSeam.backgroundUploadChunk.takeHold()?.park()
    } catch {
      // The task was never started, so no callback will come for it: end the upload here.
      failed(upload, FileSystemError.convert(error))
      return
    }
    lock.lock()
    let isCurrent = live[upload.id] === upload && upload.task === task
    lock.unlock()
    if isCurrent { task.resume() }
  }

  private func endPreparing(_ upload: BackgroundUpload) {
    lock.lock()
    upload.isPreparing = false
    lock.unlock()
  }

  // MARK: The session's side, on its delegate queue

  /// `done` is the attempt's count of body bytes sent, and `sent` the part of it since the last call.
  func didSend(_ task: URLSessionTask, sent: Int64, done: Int64) {
    lock.lock()
    guard let upload = upload(of: task) else {
      lock.unlock()
      return
    }
    if upload.task == nil, !upload.isPreparing { upload.task = task }
    guard upload.task === task else {
      lock.unlock()
      return
    }
    upload.awaitsFirstByteAfterRestart = false
    let previous = upload.lastSent
    // The system resent the body in its own task, restarting its count. The first call of the new
    // attempt may already exceed the last count, so its own starting point is checked too.
    let sentAgain = done < previous || done - sent < previous
    let held = sentAgain ? heldCount(of: upload) : nil
    if sentAgain {
      upload.progress = makeReporter(for: upload.id, total: upload.totalBytes)
    }
    let total = upload.totalBytes
    upload.lastSent = done
    let progress = upload.progress
    lock.unlock()
    if sentAgain {
      NSLog("NitroFileManager: background upload sent again by the system after %lld bytes", previous)
      // The attempt that ended gives its last count first, then progress starts again from zero.
      if let held { broadcast(held, for: upload.id) }
      progress.update(done: 0)
    }
    if let total, done > total {
      // A count past the body would mean the system counts every attempt together.
      NSLog("NitroFileManager: background upload counted %lld bytes of a %lld-byte body", done, total)
    }
    progress.update(done: done)
  }

  func didComplete(_ task: URLSessionTask, error: Error?) {
    lock.lock()
    // A task of an upload that ended, or of an earlier start under the same id, finds none.
    guard let upload = upload(of: task) else {
      lock.unlock()
      return
    }
    let isCurrent = upload.task === task || (upload.task == nil && !upload.isPreparing)
    let progress = upload.progress
    lock.unlock()
    if !upload.arbiter.isCancelled, let reply = task.response as? HTTPURLResponse {
      // Any reply of this start ends the upload, even with an error or from a replaced transfer.
      replied(upload, reply: reply, sent: task.countOfBytesSent, progress: progress)
    } else if !isCurrent {
      // A failure of a transfer the library replaced, or of one it is replacing now.
      return
    } else if upload.arbiter.isCancelled {
      cancelled(upload)
    } else if let error {
      afterSessionFailure(error, of: task, upload: upload)
    } else {
      failed(upload, FileSystemError(.networkError, "The reply was not an HTTP reply"))
    }
  }

  /// Any reply ends the upload, whatever its status, and wins over a cancel that arrives now.
  private func replied(
    _ upload: BackgroundUpload, reply: HTTPURLResponse, sent: Int64, progress: TransferProgressReporter
  ) {
    try? upload.arbiter.commit()
    try? FirstStepHoldSeam.backgroundUploadSettle.takeHold()?.park()
    progress.update(done: sent)
    progress.finish()
    completed(upload, reply: reply)
  }

  /// An outside cancel resends, except a restart with no byte sent (the next launch sends it).
  /// Other errors resend only when this attempt sent more than any before it (ADR-0036).
  private func afterSessionFailure(_ error: Error, of task: URLSessionTask, upload: BackgroundUpload) {
    let native = error as NSError
    guard native.domain == NSURLErrorDomain, native.code == NSURLErrorCancelled else {
      afterConnectionFailure(error, sent: task.countOfBytesSent, upload: upload)
      return
    }
    lock.lock()
    let observers = upload.systemCancelObservers
    upload.systemCancelObservers = []
    let restarts = !upload.awaitsFirstByteAfterRestart
    upload.task = nil
    upload.awaitsFirstByteAfterRestart = true
    upload.isPreparing = restarts
    let record = BackgroundUploadStore.load(upload.id)
    lock.unlock()
    defer { observers.forEach { $0() } }
    guard restarts, let record, record.state == .active else {
      endPreparing(upload)
      return
    }
    sender.async { self.send(upload, record: record) }
  }

  private func afterConnectionFailure(_ error: Error, sent: Int64, upload: BackgroundUpload) {
    lock.lock()
    var record = BackgroundUploadStore.load(upload.id)
    let resends = record?.state == .active && sent > (record?.mostSent ?? 0)
    if resends {
      record?.mostSent = sent
      if let record { try? BackgroundUploadStore.save(record) }
      upload.task = nil
      upload.isPreparing = true
    }
    lock.unlock()
    guard resends, let record else {
      failed(upload, FileSystemError.urlSessionFailure(error))
      return
    }
    NSLog("NitroFileManager: background upload sent again by the library after %@", (error as NSError).localizedDescription)
    sender.async { self.send(upload, record: record) }
  }

  /// A record without a snapshot size had its snapshot cut short by an ended process; remake it.
  func adopt(_ tasks: [URLSessionTask]) {
    lock.lock()
    BackgroundUploadStore.deleteOrphanSnapshots()
    var orphans: [URLSessionTask] = []
    var unstarted: [URLSessionTask] = []
    for task in tasks {
      if !claim(task) {
        orphans.append(task)
      } else if task.state == .suspended {
        unstarted.append(task)
      }
    }
    var waiting: [(BackgroundUpload, StoredBackgroundUpload)] = []
    for record in BackgroundUploadStore.all() where record.state == .active {
      guard let upload = liveUpload(record.id), upload.task == nil, !upload.isPreparing else { continue }
      upload.isPreparing = true
      waiting.append((upload, record))
    }
    isReady = true
    let work = readyWork
    readyWork = []
    lock.unlock()
    orphans.forEach { $0.cancel() }
    unstarted.forEach { $0.resume() }
    for (upload, record) in waiting {
      sender.async {
        if record.snapshotSize == nil {
          self.writeSnapshot(of: upload)
        } else {
          self.send(upload, record: record)
        }
      }
    }
    work.forEach { worker.async(execute: $0) }
  }

  /// Lock held.
  private func claim(_ task: URLSessionTask) -> Bool {
    guard let upload = upload(of: task) else { return false }
    if upload.task == nil { upload.task = task }
    return upload.task === task
  }

  // MARK: Outcomes

  private func completed(_ upload: BackgroundUpload, reply: HTTPURLResponse) {
    let status = reply.statusCode
    let headers = reply.fileSystemLowercasedHeaders
    let waiters = settle(upload) { record in
      record.state = .completed
      record.status = status
      record.responseHeaders = headers
    }
    let result = BackgroundUploadResult(status: Double(status), headers: headers)
    for waiter in waiters { waiter.promise.resolve(withResult: result) }
  }

  private func failed(_ upload: BackgroundUpload, _ error: FileSystemError) {
    let waiters = settle(upload) { record in
      record.state = .failed
      record.errorCode = error.code.rawValue
      record.errorMessage = error.message
    }
    for waiter in waiters { waiter.promise.reject(withError: error) }
  }

  /// A caller's cancel removes the record whoever waits.
  private func cancelled(_ upload: BackgroundUpload) {
    let waiters = settle(upload, keepsOutcome: false) { _ in }
    let error = FileSystemError(.cancelled, "Transfer was cancelled")
    for waiter in waiters { waiter.promise.reject(withError: error) }
  }

  /// Ends `upload` once; the id is free before any promise settles. An outcome that cannot be
  /// stored drops its record, since an active record left behind would be resent after its reply.
  private func settle(
    _ upload: BackgroundUpload, keepsOutcome: Bool = true, outcome: (inout StoredBackgroundUpload) -> Void
  ) -> [BackgroundUploadWaiter] {
    lock.lock()
    guard live[upload.id] === upload else {
      lock.unlock()
      return []
    }
    live[upload.id] = nil
    let observers = upload.systemCancelObservers
    upload.systemCancelObservers = []
    upload.source = nil
    let task = upload.task
    BackgroundUploadStore.deleteSnapshot(named: upload.snapshotName)
    let waiting = upload.waiters.filter(\.isAlive)
    if waiting.isEmpty, keepsOutcome, var record = BackgroundUploadStore.load(upload.id) {
      outcome(&record)
      do {
        try BackgroundUploadStore.save(record)
      } catch {
        NSLog("NitroFileManager: cannot store a background upload's outcome; its record is dropped")
        BackgroundUploadStore.delete(upload.id)
      }
    } else {
      BackgroundUploadStore.delete(upload.id)
    }
    lock.unlock()
    task?.cancel()
    observers.forEach { $0() }
    return waiting
  }

  // MARK: Live uploads and the session

  /// What a task of `upload` carries in `taskDescription`: its start, then its id.
  private static func description(of upload: BackgroundUpload) -> String {
    "\(upload.snapshotName):\(upload.id)"
  }

  /// Nil for a task of an ended upload or another start under the same id. Lock held.
  private func upload(of task: URLSessionTask) -> BackgroundUpload? {
    guard let description = task.taskDescription, let separator = description.firstIndex(of: ":") else { return nil }
    let start = String(description[..<separator])
    let id = String(description[description.index(after: separator)...])
    guard let upload = liveUpload(id), upload.snapshotName == start else { return nil }
    return upload
  }

  /// Nil unless the record is active. Lock held.
  private func liveUpload(_ id: String) -> BackgroundUpload? {
    if let existing = live[id] { return existing }
    guard let record = BackgroundUploadStore.load(id), record.state == .active else { return nil }
    let upload = makeUpload(for: record)
    live[id] = upload
    return upload
  }

  private func makeUpload(for record: StoredBackgroundUpload) -> BackgroundUpload {
    BackgroundUpload(
      id: record.id, snapshotName: record.snapshotName, totalBytes: record.snapshotSize,
      progress: makeReporter(for: record.id, total: record.snapshotSize))
  }

  private func makeReporter(for id: String, total: Int64?) -> TransferProgressReporter {
    let progress = TransferProgressReporter { [weak self] update in
      self?.noteReported(update, for: id)
      self?.broadcast(update, for: id)
    }
    progress.start(done: 0, total: total)
    return progress
  }

  private func noteReported(_ update: ByteProgress, for id: String) {
    lock.lock()
    live[id]?.reportedSent = Int64(update.bytesDone)
    lock.unlock()
  }

  /// The last count the progress throttle held back from JS, if any. Lock held.
  private func heldCount(of upload: BackgroundUpload) -> ByteProgress? {
    guard upload.lastSent > upload.reportedSent else { return nil }
    return ByteProgress(bytesDone: Double(upload.lastSent), totalBytes: upload.totalBytes.map(Double.init))
  }

  private func activeRecord(_ id: String) -> StoredBackgroundUpload? {
    lock.lock()
    defer { lock.unlock() }
    guard let record = BackgroundUploadStore.load(id), record.state == .active else { return nil }
    return record
  }

  private func broadcast(_ progress: ByteProgress, for id: String) {
    lock.lock()
    let listeners = live[id]?.waiters.filter(\.isAlive).compactMap(\.onProgress) ?? []
    lock.unlock()
    listeners.forEach { $0(progress) }
  }

  /// Runs `work` on the worker queue once tasks match records; the first call makes the session.
  private func whenReady(_ work: @escaping () -> Void) {
    lock.lock()
    if isReady {
      lock.unlock()
      worker.async(execute: work)
      return
    }
    readyWork.append(work)
    let created = session == nil ? BackgroundUploadSession(uploads: self) : nil
    if let created { session = created }
    lock.unlock()
    created?.withAllTasks { [weak self] in self?.adopt($0) }
  }

  /// The handler is kept before any hop: an existing session can finish its events at once.
  func handleEvents(for identifier: String, completionHandler: @escaping () -> Void) {
    guard identifier == BackgroundUploadSession.identifier else { return }
    lock.lock()
    eventHandlers.append(completionHandler)
    lock.unlock()
    worker.async { self.whenReady {} }
  }

  /// Handlers wait for the sender queue, where resends run; the system may suspend the app after.
  func didFinishEvents() {
    lock.lock()
    let handlers = eventHandlers
    eventHandlers = []
    lock.unlock()
    sender.async {
      DispatchQueue.main.async { handlers.forEach { $0() } }
    }
  }

  private static func noRecord(_ id: String) -> FileSystemError {
    FileSystemError(.notFound, "No background upload has the id '\(id)'")
  }

  // MARK: Test seams

  func detachWaiters(of id: String) -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      self.lock.lock()
      let upload = self.live[id]
      upload?.waiters.removeAll()
      self.lock.unlock()
      if upload == nil {
        promise.reject(withError: FileSystemError(.notFound, "No background upload with the id '\(id)' is active"))
      } else {
        promise.resolve(withResult: ())
      }
    }
    return promise
  }

  /// Resolves once the delegate has handled the cancel as an outside stop.
  func dropTransfer(of id: String) -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      self.lock.lock()
      let upload = self.live[id]
      let task = upload?.task
      if task != nil { upload?.systemCancelObservers.append { promise.resolve(withResult: ()) } }
      self.lock.unlock()
      guard let task else {
        promise.reject(withError: FileSystemError(.notFound, "No background upload with the id '\(id)' has a transfer"))
        return
      }
      task.cancel()
    }
    return promise
  }

  func snapshotCount() -> Promise<Double> {
    let promise = Promise<Double>()
    worker.async {
      self.lock.lock()
      let count = BackgroundUploadStore.snapshotCount
      self.lock.unlock()
      promise.resolve(withResult: Double(count))
    }
    return promise
  }

  func reset() -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      BackgroundUploadSeams.reset()
      FirstStepHoldSeam.backgroundUploadChunk.release()
      FirstStepHoldSeam.backgroundUploadSettle.release()
      self.lock.lock()
      let uploads = Array(self.live.values)
      self.live.removeAll()
      for upload in uploads {
        upload.waiters.removeAll()
        upload.source = nil
      }
      BackgroundUploadStore.deleteAll()
      let session = self.session
      self.lock.unlock()
      uploads.forEach { $0.arbiter.cancelIfActive() }
      // A snapshot being written stops at its next chunk; once the sender queue runs, none is left.
      self.sender.async {
        self.lock.lock()
        BackgroundUploadStore.deleteAllSnapshots()
        self.lock.unlock()
        guard let session else {
          promise.resolve(withResult: ())
          return
        }
        session.withAllTasks { tasks in
          tasks.forEach { $0.cancel() }
          promise.resolve(withResult: ())
        }
      }
    }
    return promise
  }
}
