import Foundation
import NitroModules
import UIKit

/// Background uploads (ADR-0036): one stored record per upload until its outcome reaches JS, the
/// snapshot of its request body, the system's background session that sends it, and the
/// promises waiting on it in this process. The lock guards the records, the live uploads and the
/// session; promises settle and callbacks run outside it. Requests run on the worker queue, the
/// snapshot and the start of each attempt on the sender queue, where a test hold may park, and
/// the system's callbacks on the session's delegate queue.
///
/// A record is written before the snapshot, and the snapshot before the first session task. Each
/// task carries its upload's start, so a task of an upload that ended never reaches a later one
/// under the same id. The snapshot is deleted when the upload ends; the record, with only the
/// reply's status and headers or the error, stays until the outcome reaches JS. Both are gone
/// before the promises the outcome settles are told.
final class BackgroundUploads: @unchecked Sendable {
  static let shared = BackgroundUploads()

  private let lock = NSLock()
  private let worker = DispatchQueue(label: "nitro.network.background-uploads", qos: .utility)
  private let sender = DispatchQueue(label: "nitro.network.background-uploads.sender", qos: .utility)
  private var live: [String: BackgroundUpload] = [:]
  private var session: BackgroundUploadSession?
  /// True once the session's tasks were matched to the records.
  private var isReady = false
  private var readyWork: [() -> Void] = []
  /// The app delegate's handlers, to call once the system has delivered every queued event.
  private var eventHandlers: [() -> Void] = []

  private init() {}

  var isSupported: Bool { !BackgroundUploadSeams.unsupported }

  // MARK: Requests

  /// The app uses `Network`: connect to the background session when a record or a snapshot
  /// exists, so uploads that ended while the app was not running get their outcome stored, a
  /// snapshot an ended process did not finish is made again, and orphans are removed.
  func wake() {
    worker.async {
      BackgroundSessionEvents.register()
      if !BackgroundUploadStore.isEmpty || BackgroundUploadStore.snapshotCount > 0 { self.whenReady {} }
    }
  }

  /// Stores `draft`'s record, then writes the snapshot from `source` and sends it.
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
            .invalidArgument, "The app must be in the foreground; wait for AppState 'active'"))
          return
        }
        self.whenReady { self.begin(draft, source: source, waiter: waiter) }
      }
    }
    return promise
  }

  /// One record per upload whose outcome has not reached JS; none on a device without support.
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

  /// Settles with a stored outcome at once, or waits on an active upload.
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

  /// Claims the id and stores the record. Writing the snapshot is the upload's next step.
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

  /// Takes a stored outcome out of the store and delivers it, or adds `waiter` to an active upload.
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
    // An operation that is already cancelled cancels the upload here, at once.
    watchCancel(of: waiter.operation, for: id)
  }

  /// Hands a stored outcome to the one promise that took it.
  private func deliver(_ record: StoredBackgroundUpload, to waiter: BackgroundUploadWaiter) {
    if record.state == .completed {
      waiter.promise.resolve(withResult: record.result)
    } else {
      waiter.promise.reject(withError: record.storedError)
    }
  }

  // MARK: Cancel

  /// Forwards one promise's cancel to the upload. Runs at once for an operation already cancelled.
  private func watchCancel(of operation: HybridTransferOperation, for id: String) {
    operation.onCancel { [weak self] in
      self?.worker.async { self?.endEarly(id) }
    }
  }

  /// The upload's arbiter decides: an upload whose reply arrived stays finished (ADR-0001). A
  /// cancel that wins ends the upload here, before its task is cancelled, so it holds even when
  /// the process dies before the system reports the cancelled task, and even for a task that was
  /// never started. A snapshot being written or an attempt being made sees the cancel and stops.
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

  /// Writes the snapshot of `upload` from the file the start gave, else from the stored source,
  /// then sends it. A failure that leaves no snapshot ends the upload with its own code.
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

  /// Stores that `written`'s snapshot is complete. False when the upload ended meanwhile; its
  /// snapshot, which nothing will send, is deleted then.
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

  /// Sends the snapshot once, from its first byte, in a new session task. The attempt's first
  /// progress update comes before its task starts; a test hold parks between the two.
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
    // Nothing of this attempt is sent yet.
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

  /// The snapshot or the next attempt is no longer being prepared.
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
    // The system sent the body again within its own task, so its count started again from zero.
    // A count below the last one shows that, and so does a call whose own starting point, its
    // count less the bytes since the last call, is below the last count: the first call of the
    // new attempt may already report more than the last attempt did.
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
      // Any reply of this start ends the upload, also one that came with an error, as when the
      // connection dropped inside it, and one of a transfer the library has since replaced.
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

  /// A cancel that is not the library's is the system's: a stop from outside is not an error, so
  /// the snapshot is sent again from its first byte. A transfer the library started again that
  /// is cancelled before it sent any byte is not started again in this launch; the record stays
  /// active and the next launch sends it. Any other error is the system reporting a failed
  /// connection instead of sending again by itself, judged by progress (ADR-0036): the snapshot
  /// is sent again only when this attempt sent more bytes than every attempt before it.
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

  /// Matches the tasks the system still holds to the records: a task of no active record is
  /// cancelled, a claimed task that was never started is started, and an active record without a
  /// task gets one, with a snapshot made again first when the process that started it did not
  /// finish it. Snapshots no record names are removed.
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

  /// Gives `task` to the upload whose start it carries. False when no active record wants it. Lock held.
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

  /// Ends `upload` once and returns the promises to tell; an upload that already ended, or that a
  /// later start under the same id replaced, is left alone and tells no one. The snapshot is
  /// deleted and the task, if it still runs, is cancelled: no attempt follows an outcome. With JS
  /// waiting the record is deleted, and the id is free before any promise settles. With none,
  /// `outcome` is stored when `keepsOutcome`; one that cannot be stored is dropped with its
  /// record, since an active record left behind would be sent again after its reply.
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

  /// The live upload whose start `task` carries, made from its record when this process has none
  /// yet; nil for a task of an upload that ended or of another start under the same id. Lock held.
  private func upload(of task: URLSessionTask) -> BackgroundUpload? {
    guard let description = task.taskDescription, let separator = description.firstIndex(of: ":") else { return nil }
    let start = String(description[..<separator])
    let id = String(description[description.index(after: separator)...])
    guard let upload = liveUpload(id), upload.snapshotName == start else { return nil }
    return upload
  }

  /// The live upload of `id`, made from its record when this process has none yet; nil unless
  /// the record is active. Lock held.
  private func liveUpload(_ id: String) -> BackgroundUpload? {
    if let existing = live[id] { return existing }
    guard let record = BackgroundUploadStore.load(id), record.state == .active else { return nil }
    let upload = makeUpload(for: record)
    live[id] = upload
    return upload
  }

  /// A live upload for `record`, whose progress has the snapshot's total once it is known.
  private func makeUpload(for record: StoredBackgroundUpload) -> BackgroundUpload {
    BackgroundUpload(
      id: record.id, snapshotName: record.snapshotName, totalBytes: record.snapshotSize,
      progress: makeReporter(for: record.id, total: record.snapshotSize))
  }

  /// A new progress counter for one attempt of `id`, starting from zero. Each count it gives JS
  /// is kept as the attempt's reported count.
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

  /// The current attempt's last count when the progress throttle held it back from JS; nil when
  /// JS has it already. Lock held.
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

  /// Progress reaches every promise waiting in a live runtime.
  private func broadcast(_ progress: ByteProgress, for id: String) {
    lock.lock()
    let listeners = live[id]?.waiters.filter(\.isAlive).compactMap(\.onProgress) ?? []
    lock.unlock()
    listeners.forEach { $0(progress) }
  }

  /// Runs `work` on the worker queue once the session exists and its tasks were matched to the
  /// records. The first call creates the session.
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

  /// The app delegate got events for the uploads' session; the system waits for the handler. It
  /// is kept before any hop: a session that already exists can finish its events at once.
  func handleEvents(for identifier: String, completionHandler: @escaping () -> Void) {
    guard identifier == BackgroundUploadSession.identifier else { return }
    lock.lock()
    eventHandlers.append(completionHandler)
    lock.unlock()
    worker.async { self.whenReady {} }
  }

  /// The system delivered every queued event. Each outcome was stored inside its own callback,
  /// but a resend runs on the sender queue, so the app delegate's handlers run once that queue
  /// has done what the callbacks queued, and the system may suspend the app only then.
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

  /// Drops every promise waiting on `id` unsettled, as a JS reload does.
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

  /// Cancels the session task of `id` the way the system does, and resolves once the delegate
  /// has handled that cancel as it handles a stop from outside.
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

  /// How many snapshots the library holds, complete or not.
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

  /// Cancels every upload and task, deletes every record and snapshot, and ends the test overrides.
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
      // A snapshot being written on the sender queue stops at its next chunk; once that queue has
      // run, no snapshot is being made and none is left.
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
