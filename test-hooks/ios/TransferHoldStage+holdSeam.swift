extension TransferHoldStage {
  var holdSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .transferChunk
    case .beforeSettle: return .transferSettle
    }
  }
}
