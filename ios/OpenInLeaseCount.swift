/// Reference token so copies of an `OpenInSource` share one count in `SharingFaultSeams`.
final class OpenInLeaseCount: @unchecked Sendable {
  init() { SharingFaultSeams.shared.openInLeaseAcquired() }

  deinit { SharingFaultSeams.shared.openInLeaseReleased() }
}
