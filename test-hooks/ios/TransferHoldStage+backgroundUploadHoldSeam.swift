extension TransferHoldStage {
  var backgroundUploadHoldSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .backgroundUploadChunk
    case .beforeSettle: return .backgroundUploadSettle
    }
  }
}
