/// The one-shot hold armed for this stage of the next background upload attempt.
extension TransferHoldStage {
  var backgroundUploadHoldSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .backgroundUploadChunk
    case .beforeSettle: return .backgroundUploadSettle
    }
  }
}
