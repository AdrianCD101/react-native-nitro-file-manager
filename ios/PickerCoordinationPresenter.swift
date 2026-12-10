import Foundation

/// Test-only: keeps a real NSFileCoordinator read waiting; production never registers it.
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
