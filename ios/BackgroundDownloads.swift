import Foundation
import NitroModules
import UIKit

/// ADR-0032. The lock guards records, live downloads and the session; promises settle outside it.
/// A task carries its start, so it never reaches a reused id.
final class BackgroundDownloads: @unchecked Sendable {
  static let shared = BackgroundDownloads()

  private let lock = NSLock()
  private let worker = DispatchQueue(label: "nitro.network.background-downloads", qos: .utility)
  private var live: [String: BackgroundDownload] = [:]
  private var session: BackgroundDownloadSession?
  private var isReady = false
  private var readyWork: [() -> Void] = []
  private var eventHandlers: [() -> Void] = []

  private init() {}

  var isSupported: Bool { !BackgroundDownloadSeams.unsupported }

  // MARK: Requests

  /// Connects only when a record exists, to store outcomes of downloads that ended meanwhile.
  func wake() {
    worker.async {
      // Receives the events the app delegate posts, also those posted before any Swift ran.
      BackgroundSessionEvents.register()
      if !BackgroundDownloadStore.isEmpty { self.whenReady {} }
    }
  }

  /// The holds are claimed now, on the calling thread.
  func start(
    _ draft: StoredBackgroundDownload, operation: HybridTransferOperation,
    onProgress: ((ByteProgress) -> Void)?, lifetime: NetworkRuntimeLifetime
  ) -> Promise<any HybridFileSpec> {
    let promise = Promise<any HybridFileSpec>()
    let waiter = BackgroundDownloadWaiter(
      promise: promise, operation: operation, onProgress: onProgress, lifetime: lifetime)
    let holds = TransferHolds(chunk: .backgroundChunk, settle: .backgroundSettle)
    // UIKit's scene state is main-thread only; this is the request's one hop there.
    DispatchQueue.main.async {
      let isForeground = !BackgroundDownloadSeams.backgroundSimulated
        && UIApplication.shared.hasFileSystemForegroundScene
      self.worker.async {
        guard isForeground else {
          holds.release()
          promise.reject(withError: FileSystemError(
            .notForeground, "The app must be in the foreground; wait for AppState 'active'"))
          return
        }
        self.whenReady { self.begin(draft, waiter: waiter, holds: holds) }
      }
    }
    return promise
  }

  func pending() -> Promise<[BackgroundDownloadRecord]> {
    let promise = Promise<[BackgroundDownloadRecord]>()
    worker.async {
      guard self.isSupported, !BackgroundDownloadStore.isEmpty else {
        promise.resolve(withResult: [])
        return
      }
      self.whenReady {
        self.lock.lock()
        let records = BackgroundDownloadStore.all().map(\.record)
        self.lock.unlock()
        promise.resolve(withResult: records)
      }
    }
    return promise
  }

  func attach(
    to id: String, operation: HybridTransferOperation, onProgress: ((ByteProgress) -> Void)?,
    lifetime: NetworkRuntimeLifetime
  ) -> Promise<any HybridFileSpec> {
    let promise = Promise<any HybridFileSpec>()
    let waiter = BackgroundDownloadWaiter(
      promise: promise, operation: operation, onProgress: onProgress, lifetime: lifetime)
    worker.async {
      guard self.isSupported, BackgroundDownloadStore.load(id) != nil else {
        promise.reject(withError: Self.noRecord(id))
        return
      }
      self.whenReady { self.join(id, waiter: waiter) }
    }
    return promise
  }

  private func begin(_ draft: StoredBackgroundDownload, waiter: BackgroundDownloadWaiter, holds: TransferHolds) {
    do {
      try waiter.operation.begin()
      try requireFreeDestination(draft)
      try register(draft, waiter: waiter, holds: holds)
      watchCancel(of: waiter.operation, for: draft.id)
    } catch {
      holds.release()
      waiter.promise.reject(withError: FileSystemError.convert(error))
    }
  }

  /// Destination problems that need no reply reject before a record exists, as `download` rejects them.
  private func requireFreeDestination(_ draft: StoredBackgroundDownload) throws {
    let destination = try draft.destinationSnapshot()
    guard draft.destinationIsDirectory else {
      try DownloadPartialFile.checkDestination(destination, overwrite: draft.overwrite)
      return
    }
    guard try destination.withAccess({ try FileSystemDirectoryIO.metadata($0) }) != nil else {
      throw FileSystemError(.notFound, "The destination folder does not exist")
    }
  }

  private func register(
    _ draft: StoredBackgroundDownload, waiter: BackgroundDownloadWaiter, holds: TransferHolds
  ) throws {
    lock.lock()
    defer { lock.unlock() }
    guard live[draft.id] == nil, BackgroundDownloadStore.load(draft.id) == nil else {
      throw FileSystemError(
        .alreadyExists, "A background download with the id '\(draft.id)' still has a record; attach to it first")
    }
    let request = try draft.makeRequest()
    try BackgroundDownloadStore.save(draft)
    let download = makeDownload(for: draft, holds: holds)
    download.waiters.append(waiter)
    live[draft.id] = download
    download.task = session?.makeTask(with: request, description: Self.description(of: download))
    download.task?.resume()
  }

  private func join(_ id: String, waiter: BackgroundDownloadWaiter) {
    lock.lock()
    guard let record = BackgroundDownloadStore.load(id) else {
      lock.unlock()
      waiter.promise.reject(withError: Self.noRecord(id))
      return
    }
    guard record.state == .active else {
      BackgroundDownloadStore.delete(id)
      lock.unlock()
      deliver(record, to: waiter)
      return
    }
    liveDownload(id)?.waiters.append(waiter)
    lock.unlock()
    watchCancel(of: waiter.operation, for: id)
  }

  private func deliver(_ record: StoredBackgroundDownload, to waiter: BackgroundDownloadWaiter) {
    guard record.state == .completed else {
      if let status = record.httpStatus { waiter.operation.record(status: status) }
      waiter.promise.reject(withError: record.storedError)
      return
    }
    do {
      waiter.promise.resolve(withResult: HybridFile(snapshot: try record.resultSnapshot()))
    } catch {
      waiter.promise.reject(withError: FileSystemError.convert(error))
    }
  }

  // MARK: Cancel

  /// Runs at once for an operation already cancelled.
  private func watchCancel(of operation: HybridTransferOperation, for id: String) {
    operation.onCancel { [weak self] in
      self?.worker.async { self?.endEarly(id) }
    }
  }

  /// A finished download stays finished (ADR-0001); a winning cancel ends it before its task, in
  /// case the process dies. A download placing its file ends itself after unstaging (ADR-0017).
  private func endEarly(_ id: String) {
    lock.lock()
    guard let download = live[id], download.arbiter.cancelIfActive() else {
      lock.unlock()
      return
    }
    let isPlacing = download.isPlacing
    lock.unlock()
    if !isPlacing { cancelled(download) }
  }

  // MARK: The session's side, on its delegate queue

  func didWrite(_ task: URLSessionDownloadTask, done: Int64, total: Int64?) {
    guard let download = download(for: task) else { return }
    if let reply = task.response as? HTTPURLResponse, !(200...299).contains(reply.statusCode) {
      // An error reply's body is not the file: the download ends here, and its task is cancelled.
      stop(download, failure: httpError(reply.statusCode, for: download))
      return
    }
    lock.lock()
    download.awaitsFirstByteAfterRestart = false
    lock.unlock()
    report(download, done: done, total: total)
    do {
      try download.holds.afterChunk()
    } catch {
      stop(download, failure: FileSystemError.convert(error))
    }
  }

  /// The system deletes `location` when this returns, so the file is placed inside the call.
  func didFinish(_ task: URLSessionDownloadTask, at location: URL) {
    guard let download = download(for: task), let record = activeRecord(download.id) else { return }
    do {
      // Parks here when the download finished before any progress was reported.
      try download.holds.afterChunk()
      guard beginPlacing(download) else { return }
      let file = try place(location, from: task, for: download, record: record)
      download.holds.beforeSettle()
      reportFinal(download, file: file, expected: task.countOfBytesExpectedToReceive)
      completed(download, file: file)
    } catch {
      let failure = FileSystemError.convert(error)
      if failure.code == .cancelled { cancelled(download) } else { failed(download, failure) }
    }
  }

  func didComplete(_ task: URLSessionTask, error: Error?) {
    lock.lock()
    // Ended downloads, earlier starts under the same id and replaced tasks find nothing here.
    guard let download = download(of: task), download.task == nil || download.task === task else {
      lock.unlock()
      return
    }
    lock.unlock()
    if download.arbiter.isCancelled {
      cancelled(download)
    } else if let error {
      afterSessionFailure(error, of: download)
    } else {
      failed(download, FileSystemError(.unknown, "The download finished without a file"))
    }
  }

  /// An active record without a task gets a new one, from zero.
  func adopt(_ tasks: [URLSessionTask]) {
    lock.lock()
    let orphans = tasks.filter { !claim($0) }
    for record in BackgroundDownloadStore.all() where record.state == .active {
      guard let download = liveDownload(record.id), download.task == nil,
        let request = try? record.makeRequest() else { continue }
      download.task = session?.makeTask(with: request, description: Self.description(of: download))
      download.task?.resume()
    }
    isReady = true
    let work = readyWork
    readyWork = []
    lock.unlock()
    orphans.forEach { $0.cancel() }
    work.forEach { worker.async(execute: $0) }
  }

  /// Lock held.
  private func claim(_ task: URLSessionTask) -> Bool {
    guard let task = task as? URLSessionDownloadTask, let download = download(of: task) else { return false }
    if download.task == nil { download.task = task }
    return download.task === task
  }

  private func place(
    _ location: URL, from task: URLSessionDownloadTask, for download: BackgroundDownload,
    record: StoredBackgroundDownload
  ) throws -> FileSystemAccessSnapshot {
    guard let reply = task.response as? HTTPURLResponse else {
      throw FileSystemError(.networkError, "The reply was not an HTTP reply")
    }
    guard (200...299).contains(reply.statusCode) else { throw httpError(reply.statusCode, for: download) }
    try requireWholeBody(location, reply: reply)
    return try BackgroundDownloadPlacement.place(location, for: record, reply: reply, arbiter: download.arbiter)
  }

  /// The system can end a short transfer without an error; such a file fails `networkError`. A
  /// resumed range reply's announced length excludes the bytes before the range, so add them.
  private func requireWholeBody(_ location: URL, reply: HTTPURLResponse) throws {
    guard var announced = reply.fileSystemAnnouncedBodyLength else { return }
    if reply.statusCode == 206 {
      guard let range = DownloadReply.contentRange(reply) else { return }
      announced += range.start
    }
    guard let size = try FileSystemFileIO.metadata(location)?.st_size, Int64(size) < announced else { return }
    throw FileSystemError(.networkError, "The connection closed before the whole body arrived")
  }

  /// An outside cancel restarts, from resume data when left, except a restart with no byte yet:
  /// that record waits for the next launch (ADR-0032). Any other error is the system giving up.
  private func afterSessionFailure(_ error: Error, of download: BackgroundDownload) {
    let native = error as NSError
    guard native.domain == NSURLErrorDomain, native.code == NSURLErrorCancelled else {
      failed(download, FileSystemError.urlSessionFailure(error))
      return
    }
    let resumeData = native.userInfo[NSURLSessionDownloadTaskResumeData] as? Data
    lock.lock()
    let observers = download.systemCancelObservers
    download.systemCancelObservers = []
    let restarts = !download.awaitsFirstByteAfterRestart
    let task = restarts ? makeRestartTask(for: download, resumeData: resumeData) : nil
    download.task = task
    download.awaitsFirstByteAfterRestart = true
    lock.unlock()
    defer { observers.forEach { $0() } }
    guard restarts else { return }
    guard let task else {
      failed(download, FileSystemError(.unknown, "The download could not be started again"))
      return
    }
    task.resume()
  }

  /// From the system's resume data when there is some, else from zero. Lock held.
  private func makeRestartTask(for download: BackgroundDownload, resumeData: Data?) -> URLSessionDownloadTask? {
    let description = Self.description(of: download)
    if let resumeData, let task = session?.makeTask(withResumeData: resumeData, description: description) {
      return task
    }
    guard let request = try? BackgroundDownloadStore.load(download.id)?.makeRequest() else { return nil }
    return session?.makeTask(with: request, description: description)
  }

  private func stop(_ download: BackgroundDownload, failure: FileSystemError) {
    if download.arbiter.isCancelled {
      cancelled(download)
    } else {
      failed(download, failure)
    }
  }

  /// False when the download ended meanwhile.
  private func beginPlacing(_ download: BackgroundDownload) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard live[download.id] === download else { return false }
    download.isPlacing = true
    return true
  }

  private func httpError(_ status: Int, for download: BackgroundDownload) -> FileSystemError {
    download.arbiter.record(status: status)
    return FileSystemError(.httpError, "HTTP \(status)")
  }

  private func report(_ download: BackgroundDownload, done: Int64, total: Int64?) {
    if !download.reportsProgress {
      download.reportsProgress = true
      download.progress.start(done: 0, total: total)
    }
    download.progress.update(done: done)
  }

  private func reportFinal(_ download: BackgroundDownload, file: FileSystemAccessSnapshot, expected: Int64) {
    let size = try? file.withAccess { try FileSystemFileIO.metadata($0)?.st_size }
    if let size { report(download, done: Int64(size), total: expected > 0 ? expected : nil) }
    download.progress.finish()
  }

  // MARK: Outcomes

  private func completed(_ download: BackgroundDownload, file: FileSystemAccessSnapshot) {
    let location = try? FileSystemSandboxLocation.capture(file.url)
    let waiters = settle(download) { record in
      record.state = .completed
      record.result = location
    }
    for waiter in waiters { waiter.promise.resolve(withResult: HybridFile(snapshot: file)) }
  }

  private func failed(_ download: BackgroundDownload, _ error: FileSystemError) {
    let status = download.arbiter.httpStatus.map { Int($0) }
    let waiters = settle(download) { record in
      record.state = .failed
      record.errorCode = error.code.rawValue
      record.errorMessage = error.message
      record.httpStatus = status
    }
    for waiter in waiters {
      if let status { waiter.operation.record(status: status) }
      waiter.promise.reject(withError: error)
    }
  }

  /// A caller's cancel removes the record whoever waits. The system's data is already gone.
  private func cancelled(_ download: BackgroundDownload) {
    let waiters = settle(download, keepsOutcome: false) { _ in }
    let error = FileSystemError(.cancelled, "Transfer was cancelled")
    for waiter in waiters { waiter.promise.reject(withError: error) }
  }

  /// Ends `download` once; the id is free before any promise settles. An outcome that cannot be
  /// stored drops its record, since an active record left behind would be downloaded again.
  private func settle(
    _ download: BackgroundDownload, keepsOutcome: Bool = true,
    outcome: (inout StoredBackgroundDownload) -> Void
  ) -> [BackgroundDownloadWaiter] {
    lock.lock()
    guard live[download.id] === download else {
      lock.unlock()
      return []
    }
    live[download.id] = nil
    let observers = download.systemCancelObservers
    download.systemCancelObservers = []
    let task = download.task
    let waiting = download.waiters.filter(\.isAlive)
    if waiting.isEmpty, keepsOutcome, var record = BackgroundDownloadStore.load(download.id) {
      outcome(&record)
      do {
        try BackgroundDownloadStore.save(record)
      } catch {
        NSLog("NitroFileManager: cannot store a background download's outcome; its record is dropped")
        BackgroundDownloadStore.delete(download.id)
      }
    } else {
      BackgroundDownloadStore.delete(download.id)
    }
    lock.unlock()
    download.holds.release()
    task?.cancel()
    observers.forEach { $0() }
    return waiting
  }

  // MARK: Live downloads and the session

  /// What a task of `download` carries in `taskDescription`: its start, then its id.
  private static func description(of download: BackgroundDownload) -> String {
    "\(download.start):\(download.id)"
  }

  /// Takes the task as the download's own when it has none.
  private func download(for task: URLSessionDownloadTask) -> BackgroundDownload? {
    lock.lock()
    defer { lock.unlock() }
    return claim(task) ? download(of: task) : nil
  }

  /// Nil for a task of an ended download or another start under the same id. Lock held.
  private func download(of task: URLSessionTask) -> BackgroundDownload? {
    guard let description = task.taskDescription, let separator = description.firstIndex(of: ":") else {
      return nil
    }
    let start = String(description[..<separator])
    let id = String(description[description.index(after: separator)...])
    guard let download = liveDownload(id), download.start == start else { return nil }
    return download
  }

  /// Nil unless the record is active. Lock held.
  private func liveDownload(_ id: String) -> BackgroundDownload? {
    if let existing = live[id] { return existing }
    guard let record = BackgroundDownloadStore.load(id), record.state == .active else { return nil }
    let download = makeDownload(for: record, holds: TransferHolds(chunk: nil, settle: nil))
    live[id] = download
    return download
  }

  private func makeDownload(for record: StoredBackgroundDownload, holds: TransferHolds) -> BackgroundDownload {
    let id = record.id
    return BackgroundDownload(id: id, start: record.start, holds: holds) { [weak self] progress in
      self?.broadcast(progress, for: id)
    }
  }

  private func activeRecord(_ id: String) -> StoredBackgroundDownload? {
    lock.lock()
    defer { lock.unlock() }
    guard let record = BackgroundDownloadStore.load(id), record.state == .active else { return nil }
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
    let created = session == nil ? BackgroundDownloadSession(downloads: self) : nil
    if let created { session = created }
    lock.unlock()
    created?.withAllTasks { [weak self] in self?.adopt($0) }
  }

  /// The handler is kept before any hop: an existing session can finish its events at once.
  func handleEvents(for identifier: String, completionHandler: @escaping () -> Void) {
    guard identifier == BackgroundDownloadSession.identifier else { return }
    lock.lock()
    eventHandlers.append(completionHandler)
    lock.unlock()
    worker.async { self.whenReady {} }
  }

  /// Each outcome was stored inside its own callback, so the handlers can run now.
  func didFinishEvents() {
    lock.lock()
    let handlers = eventHandlers
    eventHandlers = []
    lock.unlock()
    DispatchQueue.main.async { handlers.forEach { $0() } }
  }

  private static func noRecord(_ id: String) -> FileSystemError {
    FileSystemError(.notFound, "No background download has the id '\(id)'")
  }

  // MARK: Test seams

  func detachWaiters(of id: String) -> Promise<Void> {
    withLiveDownload(id) { $0.waiters.removeAll() }
  }

  /// Leaves resume data; resolves once the delegate has handled the cancel as an outside stop.
  func dropTransfer(of id: String) -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      self.lock.lock()
      let download = self.live[id]
      let task = download?.task
      if task != nil { download?.systemCancelObservers.append { promise.resolve(withResult: ()) } }
      self.lock.unlock()
      guard let task else {
        promise.reject(withError: FileSystemError(.notFound, "No background download with the id '\(id)' has a transfer"))
        return
      }
      task.cancel(byProducingResumeData: { _ in })
    }
    return promise
  }

  func reset() -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      BackgroundDownloadSeams.reset()
      FirstStepHoldSeam.backgroundChunk.release()
      FirstStepHoldSeam.backgroundSettle.release()
      self.lock.lock()
      let downloads = Array(self.live.values)
      self.live.removeAll()
      downloads.forEach { $0.waiters.removeAll() }
      BackgroundDownloadStore.deleteAll()
      let session = self.session
      self.lock.unlock()
      for download in downloads {
        download.arbiter.cancelIfActive()
        download.holds.release()
      }
      guard let session else {
        promise.resolve(withResult: ())
        return
      }
      session.withAllTasks { tasks in
        tasks.forEach { $0.cancel() }
        promise.resolve(withResult: ())
      }
    }
    return promise
  }

  /// Runs `work` under the lock; `notFound` when no download is active.
  private func withLiveDownload(_ id: String, _ work: @escaping (BackgroundDownload) -> Void) -> Promise<Void> {
    let promise = Promise<Void>()
    worker.async {
      self.lock.lock()
      let download = self.live[id]
      if let download { work(download) }
      self.lock.unlock()
      if download == nil {
        promise.reject(withError: FileSystemError(.notFound, "No background download with the id '\(id)' is active"))
      } else {
        promise.resolve(withResult: ())
      }
    }
    return promise
  }
}
