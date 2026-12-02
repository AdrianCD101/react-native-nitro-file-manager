# A share result means handoff, not delivery

`share()` and `openWith()` resolve with `handed-off` or `dismissed`, and neither means the file arrived or was read. Each screen decides from what its platform reports:

- The iOS share sheet resolves from UIKit's completion handler: `handed-off` when it reports the chosen activity completed, `dismissed` when it reports it did not. Choosing an activity is not enough, so choosing Print and then cancelling the print dialog resolves `dismissed`. A completion that carries an error rejects with that error.
- iOS open with resolves `handed-off` when the open-in menu begins sending the file to the chosen app, and `dismissed` when the menu closes without sending.
- On Android, `share()` and `openWith()` count only the chooser's selection broadcast as a handoff, so choosing Print and then cancelling the print dialog still resolves `handed-off`. The chooser's activity result is ignored, because it is `RESULT_CANCELED` after a handoff and after a dismissal alike.

We chose this because neither platform can report delivery, and a result that claimed more would be wrong.

## Proof

- Harness asserts `handed-off` for a share to the scripted receiver on Android, settled before the receiver has read anything (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Argent asserts `dismissed` from a real share sheet (`.argent/e2e/qa-sharing-dismissal-ios.yaml`, `.argent/e2e/qa-sharing-dismissal-android.yaml`) and `handed-off` from a real `openWith()` (`.argent/e2e/qa-sharing-open-viewer-ios.yaml`, `.argent/e2e/qa-sharing-open-viewer-android.yaml`).
- On Pixel 10 (Android API 37), a one-off Argent run traced `SharingResultFragment.onActivityResult` and `SharingReceiver.onReceive` with the Android debugger. Pressing Back and choosing Print both returned `RESULT_CANCELED` (`0`). Only choosing Print delivered the selection broadcast: the library reported `handed-off` even after the print dialog was cancelled, while pressing Back in the chooser reported `dismissed`.
- Harness asserts that an iOS activity completion that carries an error rejects with that error (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Untested: on a real sheet or menu, the iOS share sheet's `handed-off` for a completed activity and `dismissed` for Print then Cancel, and open-with dismissal on both platforms. Jest checks only that the wrapper passes a mocked answer through (`example/__tests__/unit/wrappers.test.ts`).
