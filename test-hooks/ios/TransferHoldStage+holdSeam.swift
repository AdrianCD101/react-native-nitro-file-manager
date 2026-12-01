extension TransferHoldStage {
  /// The one-shot hold armed for this stage of the next transfer.
  var holdSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .transferChunk
    case .beforeSettle: return .transferSettle
    }
  }
}
