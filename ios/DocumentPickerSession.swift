import Foundation
import UIKit

/// All state belongs to main. Each delegate belongs to exactly one controller;
/// late/duplicate callbacks can never be routed through a newer global session.
@MainActor
final class DocumentPickerSession: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private static var current: DocumentPickerSession?
  private let token = UUID()
  private let operation: HybridPickerOperation
  private let configuration: PickerConfiguration
  private let completion: @Sendable (Result<[URL], FileSystemError>) -> Void
  private var picker: PickerViewController?
  private var delivered = false
  private var presenting = false
  private var wantsDismissal = false
  private var dismissalHeld = false
  private var slotReleased = false

  private init(operation: HybridPickerOperation, configuration: PickerConfiguration,
    completion: @escaping @Sendable (Result<[URL], FileSystemError>) -> Void) {
    self.operation = operation
    self.configuration = configuration
    self.completion = completion
    super.init()
  }

  static func present(operation: HybridPickerOperation, configuration: PickerConfiguration,
    completion: @escaping @Sendable (Result<[URL], FileSystemError>) -> Void) {
    do { try operation.requireRunning() } catch { return }
    let scripted = PickerTestSeams.shared.takeScriptedSelection()
    if let scripted, case .immediate(let urls) = scripted {
      PickerTestSeams.shared.presentationStarted()
      if holdScriptedDismissal(urls, configuration: configuration, operation: operation, completion: completion) {
        return
      }
      PickerScriptedExport.deliver(urls, configuration: configuration, operation: operation, completion: completion)
      return
    }
    guard current == nil else {
      completion(.failure(FileSystemError(.busy, "A picker is already open")))
      return
    }
    // Before the shared gate, so this refusal holds nothing that it must release.
    do { try SystemScreenForeground.require() } catch {
      completion(.failure(FileSystemError.convert(error)))
      return
    }
    let session = DocumentPickerSession(operation: operation, configuration: configuration, completion: completion)
    do { try FileSystemPresentationGate.acquire(session.token) } catch {
      completion(.failure(FileSystemError.convert(error)))
      return
    }
    current = session
    PickerTestSeams.shared.presentationStarted()
    operation.onDismiss { [weak session] in
      DispatchQueue.main.async { session?.requestDismissal() }
    }
    if let scripted, case .afterDisappearance(let urls, let callbackDelay) = scripted {
      session.simulateDisappearance(selection: urls, callbackDelay: callbackDelay)
    } else {
      session.show()
    }
  }

  /// Test seam: with a `dismissal` hold armed, a scripted selection stands in for a chooser
  /// that is still on screen. It keeps the shared presentation gate until the hold is
  /// released, then frees the gate and delivers the selection.
  private static func holdScriptedDismissal(_ scripted: [URL], configuration: PickerConfiguration,
    operation: HybridPickerOperation, completion: @escaping @Sendable (Result<[URL], FileSystemError>) -> Void) -> Bool {
    guard PickerHoldSeams.shared.isArmed(for: .dismissal) else { return false }
    let token = UUID()
    do { try FileSystemPresentationGate.acquire(token) } catch {
      completion(.failure(FileSystemError.convert(error)))
      return true
    }
    guard PickerHoldSeams.shared.claim(.dismissal) else {
      FileSystemPresentationGate.release(token)
      return false
    }
    DispatchQueue.global(qos: .userInitiated).async {
      let held = Result { try PickerHoldSeams.shared.wait(.dismissal) }
      DispatchQueue.main.async {
        FileSystemPresentationGate.release(token)
        switch held {
        case .success:
          PickerScriptedExport.deliver(scripted, configuration: configuration, operation: operation, completion: completion)
        case .failure(let error): completion(.failure(FileSystemError.convert(error)))
        }
      }
    }
    return true
  }

  private func show() {
    do { try operation.requireRunning() } catch { releaseSlot(); return }
    guard let presenter = UIApplication.shared.fileSystemPresenter,
      presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
      deliver(.failure(FileSystemError(.unknown, "No window is available to present the picker from")))
      releaseSlot()
      return
    }
    guard !presenter.isBeingPresented else {
      deliver(.failure(FileSystemError(.busy, "Another presentation is still in progress")))
      releaseSlot()
      return
    }
    if PickerTestSeams.shared.consumePresentationDecline() {
      // Test seam: behave as if the system refused, without showing a chooser.
      deliver(.failure(FileSystemError(.ioError, "The system declined to present the picker")))
      releaseSlot()
      return
    }
    let picker = makePicker()
    self.picker = picker
    presenting = true
    // Acceptance is asynchronous: a synchronous `presentingViewController` check races
    // the presentation on iOS 26 and settles the request while the chooser still appears.
    presenter.fileSystemPresent(picker, accepted: { [weak self] accepted in
      guard let self, !accepted else { return }
      self.presenting = false
      self.deliver(.failure(FileSystemError(.ioError, "The system declined to present the picker")))
      self.releaseSlot()
    }, completion: { [weak self] in
      guard let self else { return }
      self.presenting = false
      if self.wantsDismissal { self.requestDismissal() }
    })
  }

  private func makePicker() -> PickerViewController {
    // Obtain current-workflow access to originals in both modes. Copy mode's
    // complete import is owned by the background transaction, so UIKit creates no
    // additional temporary whole-file copies before native cancellation can act.
    let picker: PickerViewController
    if let exporting = configuration.exporting {
      // UIKit copies the offered file into the chosen location itself and reports that destination.
      picker = PickerViewController(forExporting: [exporting], asCopy: true)
    } else {
      picker = PickerViewController(forOpeningContentTypes: configuration.types, asCopy: false)
      picker.allowsMultipleSelection = configuration.allowsMultiple
    }
    picker.directoryURL = configuration.initial?.url
    picker.delegate = self
    picker.didDismiss = { [weak self] in self?.dismissed() }
    picker.presentationController?.delegate = self
    return picker
  }

  /// Test seam: use the actual disappearance and delegate paths, with this session's controller.
  private func simulateDisappearance(selection: [URL], callbackDelay: TimeInterval) {
    let picker = makePicker()
    self.picker = picker
    dismissed()
    guard !selection.isEmpty else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + callbackDelay) { [self] in
      PickerScriptedExport.deliver(selection, configuration: configuration, operation: operation) { [self] result in
        // Scripted exports can finish on a worker. Delegate state is owned by main.
        DispatchQueue.main.async {
          switch result {
          case .success(let urls): self.documentPicker(picker, didPickDocumentsAt: urls)
          case .failure(let error): self.deliver(.failure(error))
          }
        }
      }
    }
  }

  private func deliver(_ result: Result<[URL], FileSystemError>) {
    guard !delivered else { return }
    delivered = true
    guard PickerHoldSeams.shared.claim(.dismissal) else {
      completion(result)
      return
    }
    // Test seam: the chooser has answered; the request waits for the release off main.
    let completion = completion
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        try PickerHoldSeams.shared.wait(.dismissal)
        completion(result)
      } catch { completion(.failure(FileSystemError.convert(error))) }
    }
  }

  private func requestDismissal() {
    wantsDismissal = true
    guard !presenting else { return }
    guard !dismissalHeld else { return }
    // Test seam: cancellation may settle while the real chooser remains on screen.
    // Keep its UI slot until actual dismissal, without blocking UIKit or changing
    // the ordinary (unarmed) cancellation path.
    if PickerHoldSeams.shared.claim(.dismissal) {
      dismissalHeld = true
      DispatchQueue.global(qos: .userInitiated).async {
        let held = Result { try PickerHoldSeams.shared.wait(.dismissal) }
        DispatchQueue.main.async { [self] in
          dismissalHeld = false
          if case .failure(let error) = held { deliver(.failure(FileSystemError.convert(error))) }
          requestDismissal()
        }
      }
      return
    }
    guard let picker, picker.presentingViewController != nil else { dismissed(); return }
    if picker.isBeingDismissed, let transition = picker.transitionCoordinator {
      transition.animate(alongsideTransition: nil) { [weak self] context in
        if !context.isCancelled { self?.dismissed() }
        else { self?.requestDismissal() }
      }
      return
    }
    picker.dismiss(animated: true) { [weak self] in self?.dismissed() }
  }

  /// The picker is a remote view controller on iOS 26: its view can disappear
  /// before the selection callback crosses from its process, so disappearance
  /// must not decide the outcome. It releases the UI slot at once and gives the
  /// delegate a bounded grace period before an undelivered pick becomes a dismissal.
  private static let lateResultGrace: TimeInterval = 5

  private func dismissed() {
    // UIKit can notify through both view disappearance and presentation dismissal.
    // Start one fallback for this controller, without extending its lifetime twice.
    guard !slotReleased else { return }
    releaseSlot()
    guard !delivered else { return }
    // Capture self strongly: `current` no longer retains the session, and the
    // picker holds its delegate weakly, so a late callback needs this to survive.
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.lateResultGrace) { self.deliver(.success([])) }
  }

  private func releaseSlot() {
    slotReleased = true
    FileSystemPresentationGate.release(token)
    if Self.current === self { Self.current = nil }
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    guard controller === picker else { return }
    if slotReleased { PickerTestSeams.shared.recordLatePickerCallback() }
    deliver(.success(urls))
    requestDismissal()
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    guard controller === picker else { return }
    deliver(.success([]))
    requestDismissal()
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    guard presentationController.presentedViewController === picker else { return }
    dismissed()
  }
}
