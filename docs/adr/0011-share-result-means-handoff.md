# A share result means handoff, not delivery

`share()` and `openWith()` resolve with `handed-off` or `dismissed` based strictly on what each platform's system screen reports, and neither means the receiving app read the file. Neither iOS nor Android reports actual delivery, so claiming anything stronger would mislead callers.

## Consequences

- **iOS share sheet:** resolves from UIKit's completion handler (`handed-off` if the activity completed, `dismissed` if not—so choosing Print and cancelling the print dialog resolves `dismissed`), and rejects if the completion carries an error.
- **iOS open-with menu:** resolves `handed-off` when the menu begins sending the file to the chosen app, and `dismissed` when it closes without sending.
- **Android `share()` and `openWith()`:** count only the system sheet's chosen-target broadcast as `handed-off` (so choosing Print and cancelling the print dialog still resolves `handed-off`), ignoring the Activity result because Android returns `RESULT_CANCELED` after both handoff and dismissal.

## Proof

- Harness asserts `handed-off` on Android for a share to a scripted receiver settled before the receiver reads anything (`example/__tests__/sharing/shareReceiver.android.harness.ts`), and asserts that an iOS activity completion error rejects with that error (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Argent asserts `dismissed` from a real share sheet (`.argent/e2e/qa-sharing-dismissal-ios.yaml`, `.argent/e2e/qa-sharing-dismissal-android.yaml`) and `handed-off` from a real `openWith()` (`.argent/e2e/qa-sharing-open-viewer-ios.yaml`, `.argent/e2e/qa-sharing-open-viewer-android.yaml`).
- Untested in saved tests: real-sheet iOS `handed-off`, Print-then-Cancel on either platform, and open-with dismissal on either platform; Jest only verifies that the JS wrapper forwards a mocked result (`example/__tests__/unit/wrappers.test.ts`).
