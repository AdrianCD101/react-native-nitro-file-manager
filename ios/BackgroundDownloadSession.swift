import Foundation

/// The app's one background `URLSession` for downloads, and the delegate the system calls while
/// the app runs and after it relaunches the app. Tasks that outlived the last process reconnect
/// only to a session with the same identifier, so it is created whenever a record exists. Each
/// task carries its record's start and id in `taskDescription`, the one task field that survives
/// a relaunch. Every callback runs on one serial queue and is handed to `BackgroundDownloads`.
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
    // The request is the one `download` sends from its ephemeral session: no cookies and no stored
    // credentials of the app's shared stores.
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
  }

  /// A new task for `request`, named by `description` and not yet started.
  func makeTask(with request: URLRequest, description: String) -> URLSessionDownloadTask? {
    let task = session?.downloadTask(with: request)
    task?.taskDescription = description
    return task
  }

  /// A new task continuing from the system's resume data, named by `description` and not yet started.
  func makeTask(withResumeData data: Data, description: String) -> URLSessionDownloadTask? {
    let task = session?.downloadTask(withResumeData: data)
    task?.taskDescription = description
    return task
  }

  /// Hands every task the system still holds to `work`, on the delegate queue.
  func withAllTasks(_ work: @escaping ([URLSessionTask]) -> Void) {
    guard let session else {
      work([])
      return
    }
    session.getAllTasks(completionHandler: work)
  }

  // MARK: Session callbacks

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
