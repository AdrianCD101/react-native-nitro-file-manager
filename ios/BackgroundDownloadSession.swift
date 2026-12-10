import Foundation

/// Relaunched tasks reconnect only to the same identifier; `taskDescription`, the one task field
/// that survives a relaunch, carries the start and id.
final class BackgroundDownloadSession: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
  static let identifier = "\(Bundle.main.bundleIdentifier ?? "app").nitro-file-manager.background-downloads"

  private unowned let downloads: BackgroundDownloads
  private let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.network.background-downloads.session"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  /// Set once in `init`, after `super.init()` made `self` available as the delegate.
  private var session: URLSession?

  init(downloads: BackgroundDownloads) {
    self.downloads = downloads
    super.init()
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
    configuration.sessionSendsLaunchEvents = true
    configuration.isDiscretionary = false
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    configuration.urlCache = nil
    // As `download`'s ephemeral session: no cookies or stored credentials of the shared stores.
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
  }

  /// Not yet started.
  func makeTask(with request: URLRequest, description: String) -> URLSessionDownloadTask? {
    let task = session?.downloadTask(with: request)
    task?.taskDescription = description
    return task
  }

  /// Not yet started.
  func makeTask(withResumeData data: Data, description: String) -> URLSessionDownloadTask? {
    let task = session?.downloadTask(withResumeData: data)
    task?.taskDescription = description
    return task
  }

  /// Calls `work` on the delegate queue.
  func withAllTasks(_ work: @escaping ([URLSessionTask]) -> Void) {
    guard let session else {
      work([])
      return
    }
    session.getAllTasks(completionHandler: work)
  }

  func urlSession(
    _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
  ) {
    let total = totalBytesExpectedToWrite == NSURLSessionTransferSizeUnknown ? nil : totalBytesExpectedToWrite
    downloads.didWrite(downloadTask, done: totalBytesWritten, total: total)
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    downloads.didFinish(downloadTask, at: location)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    downloads.didComplete(task, error: error)
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    downloads.didFinishEvents()
  }
}
