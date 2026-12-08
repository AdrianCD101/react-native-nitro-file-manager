import PhotosUI
import UIKit

/// Presents the photo picker under the shared presentation gate and reports the chosen items
/// once. All state belongs to main. An empty list is a dismissal.
@MainActor
final class MediaPickerSession: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private static var current: MediaPickerSession?
  private let token = UUID()
  private let operation: HybridPickerOperation
  private let configuration: MediaPickerConfiguration
  private let completion: @Sendable (Result<[NSItemProvider], FileSystemError>) -> Void
  private var picker: PHPickerViewController?
  private var delivered = false
  private var presenting = false
  private var wantsDismissal = false
  private var slotReleased = false

  private init(operation: HybridPickerOperation, configuration: MediaPickerConfiguration,
    completion: @escaping @Sendable (Result<[NSItemProvider], FileSystemError>) -> Void) {
    self.operation = operation
    self.configuration = configuration
    self.completion = completion
    super.init()
  }

  static func present(operation: HybridPickerOperation, configuration: MediaPickerConfiguration,
    completion: @escaping @Sendable (Result<[NSItemProvider], FileSystemError>) -> Void) {
    do { try operation.requireRunning() } catch { return }
    if let scripted = PickerTestSeams.shared.takeScriptedMediaSelection() {
      // Test seam: item providers over fixture files stand in for the picker's results.
      PickerTestSeams.shared.presentationStarted()
      // The picker names each item after its asset; a provider over a file names it after its type.
      let providers = scripted.compactMap { url -> NSItemProvider? in
        let provider = NSItemProvider(contentsOf: url)
        provider?.suggestedName = url.deletingPathExtension().lastPathComponent
        return provider
      }
      guard providers.count == scripted.count else {
        completion(.failure(FileSystemError(.invalidArgument, "A scripted media selection could not be read")))
        return
      }
      completion(.success(providers))
      return
    }
    guard current == nil else {
      completion(.failure(FileSystemError(.busy, "A photo picker is already open")))
      return
    }
    // Before the shared gate, so this refusal holds nothing that it must release.
    do { try SystemScreenForeground.require() } catch {
      completion(.failure(FileSystemError.convert(error)))
      return
    }
    let session = MediaPickerSession(operation: operation, configuration: configuration, completion: completion)
    do { try FileSystemPresentationGate.acquire(session.token) } catch {
      completion(.failure(FileSystemError.convert(error)))
      return
    }
    current = session
    PickerTestSeams.shared.presentationStarted()
    operation.onDismiss { [weak session] in
      DispatchQueue.main.async { session?.requestDismissal() }
    }
    session.show()
  }

  private func show() {
    do { try operation.requireRunning() } catch { releaseSlot(); return }
    guard let presenter = UIApplication.shared.fileSystemPresenter,
      presenter.viewIfLoaded?.window != nil, !presenter.isBeingDismissed else {
      deliver(.failure(FileSystemError(.unknown, "No window is available to present the photo picker from")))
      releaseSlot()
      return
    }
    guard !presenter.isBeingPresented else {
      deliver(.failure(FileSystemError(.busy, "Another presentation is still in progress")))
      releaseSlot()
      return
    }
    if PickerTestSeams.shared.consumePresentationDecline() {
      // Test seam: behave as if the system refused, without showing the picker.
      deliver(.failure(FileSystemError(.ioError, "The system declined to present the photo picker")))
      releaseSlot()
      return
    }
    let picker = PHPickerViewController(configuration: configuration.makePickerConfiguration())
    picker.delegate = self
    picker.presentationController?.delegate = self
    self.picker = picker
    presenting = true
    presenter.fileSystemPresent(picker, accepted: { [weak self] accepted in
      guard let self, !accepted else { return }
      self.presenting = false
      self.deliver(.failure(FileSystemError(.ioError, "The system declined to present the photo picker")))
      self.releaseSlot()
    }, completion: { [weak self] in
      guard let self else { return }
      self.presenting = false
      if self.wantsDismissal { self.requestDismissal() }
    })
  }

  private func deliver(_ result: Result<[NSItemProvider], FileSystemError>) {
    guard !delivered else { return }
    delivered = true
    completion(result)
  }

  /// The photo picker never closes itself: the session dismisses it after a selection, a
  /// cancel, or an abort.
  private func requestDismissal() {
    wantsDismissal = true
    guard !presenting else { return }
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

  private func dismissed() {
    guard !slotReleased else { return }
    releaseSlot()
    // A picker closed with no reported selection, such as by a swipe, is a dismissal.
    deliver(.success([]))
  }

  private func releaseSlot() {
    slotReleased = true
    FileSystemPresentationGate.release(token)
    if Self.current === self { Self.current = nil }
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    guard picker === self.picker else { return }
    deliver(.success(results.map(\.itemProvider)))
    requestDismissal()
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    guard presentationController.presentedViewController === picker else { return }
    dismissed()
  }
}
