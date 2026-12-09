import Foundation
import OSLog
import UIKit

/// Main owns the menu and delegate. Selection settles JS; native sending still
/// owns the original's scope and controller until both sending and dismissal end.
@MainActor
final class OpenInSession: NSObject, @MainActor UIDocumentInteractionControllerDelegate {
  private static var sessions: [UUID: OpenInSession] = [:]
  private static let log = Logger(subsystem: "react-native-nitro-file-manager", category: "OpenIn")
  private let operation: HybridSharingOperation
  private let source: OpenInSource
  private var controller: UIDocumentInteractionController?
  private var state: OpenInState = .menu
  private var menuDismissed = false

  init(operation: HybridSharingOperation, source: OpenInSource) {
    self.operation = operation
    self.source = source
    super.init()
  }

  /// Present the open-in menu, rejecting when UIKit reports no eligible recipient.
  func present() {
    do {
      let presenter = try SharingSession.presenter()
      try operation.requireRunning()
      let controller = UIDocumentInteractionController(url: source.access.url)
      controller.uti = source.typeIdentifier
      controller.delegate = self
      self.controller = controller
      try operation.commitPresentation()
      Self.sessions[operation.token] = self
      SharingFaultSeams.shared.openInSessionStarted()
      operation.onTeardown { [weak self] in DispatchQueue.main.async { self?.abandon() } }
      let item = SharePresentationItem(name: source.access.url.lastPathComponent, mimeType: source.typeIdentifier)
      SharingFaultSeams.shared.openInWillPresent(SharePresentation(kind: .open, items: [item],
        activityItemCount: 1, text: nil, subject: nil, subjectWrapped: false, intentAction: nil, intentType: nil,
        excludedActivityTypes: nil))
      // Test seam: behave as if UIKit found no eligible recipient, without showing a menu.
      let shown = SharingFaultSeams.shared.consumeOpenInPresentationFailure()
        ? false
        : controller.presentOpenInMenu(from: presenter.view.fileSystemPopoverAnchor, in: presenter.view, animated: true)
      if !shown {
        finishMenu()
        operation.finish(.failure(FileSystemError(.noHandler, "No installed app can open this file")))
      }
    } catch {
      finishMenu()
      operation.finish(.failure(FileSystemError.convert(error)))
    }
  }

  func documentInteractionController(_ controller: UIDocumentInteractionController,
    willBeginSendingToApplication application: String?) {
    guard state == .menu else { return }
    Self.log.info("open-in willBeginSending token=\(self.operation.token.uuidString) application=\(application ?? "unknown", privacy: .public)")
    observe(.willBeginSending, application: application, sending: false)
    state = .sending
    operation.finish(.success(ShareResult(outcome: .handedOff, activity: application)))
  }

  func documentInteractionController(_ controller: UIDocumentInteractionController,
    didEndSendingToApplication application: String?) {
    guard state == .sending else { return }
    Self.log.info("open-in didEndSending token=\(self.operation.token.uuidString)")
    observe(.didEndSending, application: application, sending: true)
    state = .sent
    if menuDismissed { finishMenu() }
  }

  func documentInteractionControllerDidDismissOpenInMenu(_ controller: UIDocumentInteractionController) {
    guard state != .finished else { return }
    Self.log.info("open-in didDismiss token=\(self.operation.token.uuidString) sending=\(self.state == .sending)")
    observe(.didDismiss, application: nil, sending: state == .sending)
    menuDismissed = true
    FileSystemPresentationGate.release(operation.token)
    switch state {
    case .menu:
      finishMenu()
      operation.finish(.success(ShareResult(outcome: .dismissed, activity: nil)))
    case .sent: finishMenu()
    case .sending: break // Menu disappearance is not completion of native sending.
    case .finished: break
    }
  }

  /// Test seam: record the callback with whether this session still owns its controller and access.
  private func observe(_ callback: OpenInCallbackKind, application: String?, sending: Bool) {
    let retained = Self.sessions[operation.token] === self && controller != nil
    OpenInCallbackLog.shared.record(OpenInCallback(token: operation.token.uuidString,
      callback: callback, application: application, sending: sending, retained: retained))
  }

  private func abandon() {
    guard state != .finished else { return }
    controller?.dismissMenu(animated: false)
    // Runtime teardown has already settled the operation. If a handoff started,
    // its delegate still owns access until didEndSending, even without a JS runtime.
    if state != .sending { finishMenu() }
  }

  /// Release the reservation and retained controller only when native ownership ends.
  private func finishMenu() {
    state = .finished
    FileSystemPresentationGate.release(operation.token)
    controller?.delegate = nil
    controller = nil
    if Self.sessions.removeValue(forKey: operation.token) != nil { SharingFaultSeams.shared.openInSessionEnded() }
  }
}
