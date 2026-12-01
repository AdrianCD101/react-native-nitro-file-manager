/// The one-shot hold armed for this stage of the next background download.
extension TransferHoldStage {
  var backgroundHoldSeam: FirstStepHoldSeam {
    switch self {
    case .afterFirstChunk: return .backgroundChunk
    case .beforeSettle: return .backgroundSettle
    }
  }
}
