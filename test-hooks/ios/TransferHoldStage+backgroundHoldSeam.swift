extension TransferHoldStage {
  var backgroundHoldSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .backgroundChunk
    case .beforeSettle: return .backgroundSettle
    }
  }
}
