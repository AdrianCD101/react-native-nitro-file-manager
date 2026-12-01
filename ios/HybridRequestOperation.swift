/// Keeps request's native operation separate while sharing cancellation arbitration.
final class HybridRequestOperation: HybridRequestOperationSpec, @unchecked Sendable {
  private let cancellation = OperationCancellation(subject: "request")

  func cancel() throws { cancellation.cancel() }
  func begin() throws { try cancellation.begin() }
  func requireActive() throws { try cancellation.requireActive() }
  func commit() throws { try cancellation.commit() }
  func commitCompleted() { cancellation.commitCompleted() }
}
