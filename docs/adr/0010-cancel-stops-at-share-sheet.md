# Cancel stops working once the share sheet shows

An abort that lands before the presentation commit, the native step just before the library asks the system to show the sheet, rejects with `cancelled` and the sheet never appears. After that commit, abort does nothing, also while the system is still bringing the sheet up, and the request settles from the sheet. An earlier proposal had abort close the sheet too. We dropped that because force-closing the Android chooser can race with the user choosing an app and affect that app, so we could not promise the same behaviour on both platforms.

## Proof

- Harness asserts that an abort before the sheet rejects `cancelled`, counting no presentation (`example/__tests__/sharing/sharePresentation.harness.ts`).
- In a one-off Argent check on iPhone 18 Pro (iOS 27.2) and Pixel 10 (Android API 37), the SH8 **Abort under sheet** driver verified that the real sheet stayed open and the request stayed pending after abort. Dismissing the sheet then resolved the request once with `dismissed` (`example/src/sharing/checks/SharingWindowChecks.ts`).
- Untested: an abort while the real sheet is up and the request pending, in a saved test. The SH8 check above is one-off, and the saved late-abort cases abort after the native outcome (`example/__tests__/sharing/shareReceiver.android.harness.ts`, `example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
