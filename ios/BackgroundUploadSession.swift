import Foundation

/// The app's one background `URLSession` for uploads, apart from the downloads' session, and the
/// delegate the system calls while the app runs and after it relaunches the app. Tasks that
/// outlived the last process reconnect only to a session with the same identifier, so it is
/// created whenever a record exists. Each task carries its upload's start and id in
/// `taskDescription`, the one task field that survives a relaunch.
/// Every callback runs on one serial queue and is handed to `BackgroundUploads`. The reply's
/// body is not read.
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
    // The request is the one `upload` sends from its ephemeral session: no cookies and no stored
    // credentials of the app's shared stores.
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.httpCookieStorage = nil
    configuration.urlCredentialStorage = nil
    session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
  }

  /// A new task sending `file` with `request`, named by `description` and not yet started.
  func makeTask(with request: URLRequest, fromFile file: URL, description: String) -> URLSessionUploadTask? {
    let task = session?.uploadTask(with: request, fromFile: file)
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
