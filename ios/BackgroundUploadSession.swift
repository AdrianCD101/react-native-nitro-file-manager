import Foundation

/// Separate from the downloads' session. Relaunched tasks reconnect only to the same identifier;
/// `taskDescription`, the one task field that survives a relaunch, carries the start and id.
final class BackgroundUploadSession: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  static let identifier = "\(Bundle.main.bundleIdentifier ?? "app").nitro-file-manager.background-uploads"

  private unowned let uploads: BackgroundUploads
  private let queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "nitro.network.background-uploads.session"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  /// Set once in `init`, after `super.init()` made `self` available as the delegate.
  private var session: URLSession?

  init(uploads: BackgroundUploads) {
    self.uploads = uploads
    super.init()
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
    configuration.sessionSendsLaunchEvents = true
    configuration.isDiscretionary = false
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    configuration.urlCache = nil
    // As `upload`'s ephemeral session: no cookies or stored credentials of the shared stores.
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
  }

  /// Not yet started.
  func makeTask(with request: URLRequest, fromFile file: URL, description: String) -> URLSessionUploadTask? {
    let task = session?.uploadTask(with: request, fromFile: file)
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
    _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
    totalBytesSent: Int64, totalBytesExpectedToSend: Int64
  ) {
    uploads.didSend(task, sent: bytesSent, done: totalBytesSent)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    uploads.didComplete(task, error: error)
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    uploads.didFinishEvents()
  }
}
