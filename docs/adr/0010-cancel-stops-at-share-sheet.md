# Cancel stops working once the share sheet shows

Aborting before the sheet shows rejects with `cancelled` and the sheet never appears. After the sheet shows, abort does nothing. An earlier proposal had abort close the sheet too. We dropped that because force-closing the Android chooser can race with the user choosing an app and affect that app, so we could not promise the same behaviour on both platforms.

## Proof

- Harness asserts that an abort before the sheet rejects `cancelled` (`example/__tests__/sharing/sharePresentation.harness.ts`).
- In a one-off Argent check on iPhone 18 Pro (iOS 27.2) and Pixel 10 (Android API 37), the SH8 **Abort under sheet** driver verified that the real sheet stayed open and the request stayed pending after abort. Dismissing the sheet then resolved the request once with `dismissed` (`example/src/sharing/checks/SharingWindowChecks.ts`).
