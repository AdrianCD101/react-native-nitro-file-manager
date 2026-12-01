# A share result means handoff, not delivery

`share()` and `openWith()` resolve with `handed-off` when the user chose an app, or `dismissed` otherwise. Neither means the file arrived or was read. On Android only the chooser's selection broadcast counts as a handoff; the chooser's activity result is ignored, because it is `RESULT_CANCELED` after a handoff and after a dismissal alike. We chose this because neither platform can report delivery, and a result that claimed more would be wrong.

## Proof

- Harness asserts `handed-off` for a share taken by a receiver on Android (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Argent asserts `dismissed` from a real share sheet (`.argent/e2e/qa-sharing-dismissal-ios.yaml`, `.argent/e2e/qa-sharing-dismissal-android.yaml`) and `handed-off` from a real `openWith()` (`.argent/e2e/qa-sharing-open-viewer-ios.yaml`, `.argent/e2e/qa-sharing-open-viewer-android.yaml`).
- On Pixel 10 (Android API 37), a one-off Argent run traced `SharingResultFragment.onActivityResult` and `SharingReceiver.onReceive` with the Android debugger. Pressing Back and choosing Print both returned `RESULT_CANCELED` (`0`). Only choosing Print delivered the selection broadcast: the library reported `handed-off` even after the print dialog was cancelled, while pressing Back in the chooser reported `dismissed`.
