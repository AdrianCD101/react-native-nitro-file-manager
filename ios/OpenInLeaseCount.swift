/// Reference token so copies of an `OpenInSource` share one count in `SharingFaultSeams`.
final class OpenInLeaseCount: @unchecked Sendable {
  /// Records one source lease until the final copied token is released.
  init() { SharingFaultSeams.shared.openInLeaseAcquired() }

  deinit { SharingFaultSeams.shared.openInLeaseReleased() }
}
