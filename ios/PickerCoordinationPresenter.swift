import Foundation

/// Test-only presenter that keeps a real NSFileCoordinator read waiting for
/// access. The owner releases it through SnapshotReadHoldSeams; the production
/// path never registers this presenter.
final class PickerCoordinationPresenter: NSObject, NSFilePresenter, @unchecked Sendable {
  let presentedItemURL: URL?
  let presentedItemOperationQueue: OperationQueue
  private let entered: () -> Void

  init(url: URL, entered: @escaping () -> Void) {
    presentedItemURL = url
    self.entered = entered
    presentedItemOperationQueue = OperationQueue()
    presentedItemOperationQueue.maxConcurrentOperationCount = 1
    super.init()
  }

  func relinquishPresentedItem(toReader reader: @escaping @Sendable ((@Sendable () -> Void)?) -> Void) {
    entered()
    reader(nil)
  }
}
