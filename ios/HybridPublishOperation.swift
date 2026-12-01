/// Keeps publish's native operation separate while sharing cancellation arbitration.
final class HybridPublishOperation: HybridPublishOperationSpec, @unchecked Sendable {
  private let cancellation = OperationCancellation(subject: "publish")

  func cancel() throws { cancellation.cancel() }
  func begin() throws { try cancellation.begin() }
  func requireActive() throws { try cancellation.requireActive() }
  func commit() throws { try cancellation.commit() }
}
