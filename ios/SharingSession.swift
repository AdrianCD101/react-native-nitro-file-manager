import Foundation
import OSLog
import UIKit

/// Main owns UI and the completion/retention rendezvous. The activity callback
/// supplies the outcome; disappearance only releases presentation ownership.
@MainActor
final class SharingSession: NSObject, UIPopoverPresentationControllerDelegate {
  private static var sessions: [UUID: SharingSession] = [:]
  private static let log = Logger(subsystem: "react-native-nitro-file-manager", category: "Sharing")
  private let operation: HybridSharingOperation
  private let store: SharingStore
  private var controller: SharingViewController?
  private var outcome: Result<ShareResult, FileSystemError>?
  private var retention: Result<Void, FileSystemError>?
  private var disappeared = false
  private var presenting = false
  private var abandoned = false

  init(operation: HybridSharingOperation, store: SharingStore) {
    self.operation = operation
    self.store = store
    super.init()
  }

  static func presenter() throws -> UIViewController {
    try SystemScreenForeground.require()
    // A foreground scene without one key window, or a presenter not in a window, is unexpected.
    guard let presenter = UIApplication.shared.fileSystemPresenter,
      presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
      throw FileSystemError(.unknown, "An unambiguous foreground window is required for sharing")
    }
    guard !presenter.isBeingPresented else {
      throw FileSystemError(.busy, "Another presentation is still in progress")
    }
    return presenter
  }

  /// Presents the sheet for prepared attachments. `excludedActivityTypes` are
  /// `UIActivity.ActivityType` raw values to hide; empty hides nothing.
  func present(_ attachments: [SharingAttachment], text: String?, subject: String?,
    excludedActivityTypes: [String], worker: DispatchQueue) throws {
    let presenter = try Self.presenter()
    try operation.requireRunning()
    // Keep staged URLs as the actual items, including the subject-bearing source.
    // The session holds `store`, so its retention lease outlives the sheet.
    var items: [Any] = attachments.map(\.url)
    if let subject, let first = attachments.first {
      items[0] = SharingSubjectItemSource(url: first.url, subject: subject)
    }
    if let text { items.append(text) }
    let controller = SharingViewController(activityItems: items, applicationActivities: nil)
    if !excludedActivityTypes.isEmpty {
      controller.excludedActivityTypes = excludedActivityTypes.map(UIActivity.ActivityType.init(rawValue:))
    }
    self.controller = controller
    controller.completionWithItemsHandler = { [weak self] activityType, completed, _, error in
      // Fulfilment stays "dismissed or handed off"; Print -> Cancel reports
      // completed == false without an error, so it must not become a rejection.
      let activity = activityType?.rawValue ?? "none"
      let failure = error.map { String(describing: $0) } ?? "nil"
      Self.log.info("share sheet finished activityType=\(activity, privacy: .public) completed=\(completed) error=\(failure, privacy: .private)")
      let result = ShareResult(activityType: activityType, completed: completed)
      // UIKit documents when this callback runs, but not its queue. Re-enter the session owner once.
      DispatchQueue.main.async {
        self?.completed(error.map { .failure(FileSystemError.convert($0)) } ?? .success(result))
      }
    }
    controller.didDismiss = { [weak self] in self?.didDisappear() }
    controller.presentationController?.delegate = self
    if let popover = controller.popoverPresentationController {
      popover.sourceView = presenter.view
      popover.sourceRect = presenter.view.fileSystemPopoverAnchor
      popover.permittedArrowDirections = []
    }
    try operation.commitPresentation()
    let date = Date()
    Self.sessions[operation.token] = self
    operation.onTeardown { [weak self] in DispatchQueue.main.async { self?.abandon() } }
    presenting = true
    // Acceptance is asynchronous: a synchronous `presentingViewController` check races
    // the presentation on iOS 26. The retention record is written only once accepted.
    let names = attachments.map { SharePresentationItem(name: $0.url.lastPathComponent, mimeType: $0.mimeType) }
    SharingFaultSeams.shared.shareWillPresent(SharePresentation(kind: .share, items: names,
      activityItemCount: Double(items.count), text: text, subject: subject,
      subjectWrapped: subject != nil && !attachments.isEmpty, intentAction: nil, intentType: nil,
      excludedActivityTypes: controller.excludedActivityTypes?.map(\.rawValue)))
    if SharingFaultSeams.shared.consumePresentationDecline() {
      // Test seam: behave as if the system refused, without showing a sheet.
      presentationDecided(false, date: date, worker: worker)
      return
    }
    if SharingFaultSeams.shared.consumeActivityCompletionFailure() {
      // Test seam: take the accepted path with no sheet, then deliver an erroring
      // activity completion and the disappearance, in UIKit's order.
      presenting = false
      presentationDecided(true, date: date, worker: worker)
      controller.completionWithItemsHandler?(.print, false, nil, SharingFaultSeams.injectedActivityError())
      didDisappear()
      return
    }
    presenter.fileSystemPresent(controller, accepted: { [weak self] accepted in
      self?.presentationDecided(accepted, date: date, worker: worker)
    }, completion: { [weak self] in
      self?.presentationCompleted()
    })
  }

  private func presentationDecided(_ accepted: Bool, date: Date, worker: DispatchQueue) {
    let store = self.store
    guard accepted else {
      presenting = false
      didDisappear()
      worker.async { [weak self] in
        let failure = Self.discardDeclined(store)
        DispatchQueue.main.async {
          self?.retention = .success(())
          self?.completed(.failure(failure))
        }
      }
      return
    }
    SharingTestSeams.shared.presentationAccepted(batch: store.id)
    worker.async { [weak self] in
      let saved = Result {
        try SharingTestSeams.shared.pass(.afterPresentation, batch: store.id)
        try store.recordPresentation(at: date)
      }.mapError(FileSystemError.convert)
      DispatchQueue.main.async { self?.retention = saved; self?.settle() }
    }
  }

  private func presentationCompleted() {
    presenting = false
    if abandoned { abandon() }
  }

  /// Worker-only: the system refused the sheet, so the batch is discarded now.
  private nonisolated static func discardDeclined(_ store: SharingStore) -> FileSystemError {
    let failure = FileSystemError(.ioError, "The system declined to present sharing")
    do { try store.discard() } catch {
      return failure.appendingCleanupFailure(error, label: "share cleanup")
    }
    return failure
  }

  private func completed(_ result: Result<ShareResult, FileSystemError>) {
    guard outcome == nil else { return }
    outcome = result
    settle()
  }

  private func settle() {
    if let retention, case .failure(let error) = retention {
      operation.finish(.failure(error))
    } else if let outcome, retention != nil { operation.finish(outcome) }
    let outcomeKnown = outcome != nil || abandoned
    if disappeared && retention != nil && outcomeKnown {
      Self.sessions.removeValue(forKey: operation.token)
      controller = nil
    }
  }

  private func didDisappear() {
    disappeared = true
    FileSystemPresentationGate.release(operation.token)
    settle()
  }

  private func abandon() {
    abandoned = true
    guard !presenting else { return }
    guard let controller, controller.presentingViewController != nil else { didDisappear(); return }
    controller.dismiss(animated: false) { [weak self] in self?.didDisappear() }
  }

  /// UIKit asks for a new anchor when the presenting view changes size, typically on
  /// rotation. Recomputing from the view's current bounds keeps the popover at the
  /// bottom centre; a rect set only at presentation time keeps the old midpoint.
  func popoverPresentationController(_ popoverPresentationController: UIPopoverPresentationController,
    willRepositionPopoverTo rect: UnsafeMutablePointer<CGRect>,
    in view: AutoreleasingUnsafeMutablePointer<UIView>) {
    rect.pointee = view.pointee.fileSystemPopoverAnchor
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    guard presentationController.presentedViewController === controller else { return }
    // UIKit's activity completion callback is the error-bearing outcome. Its
    // documented dismissal callback also covers outside-tap and Print -> Cancel.
    didDisappear()
  }
}
