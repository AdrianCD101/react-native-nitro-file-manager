# share() copies files before the sheet opens

`share()` always copies every file into library-owned share copies before showing the share sheet. It accepts every readable file, including `content://` sources and bundled assets. If any copy fails, nothing is shown. This replaces an earlier proposal that passed `content://` through unchanged and rejected assets. The reason was not recorded (sharing interview, 2026-09-11).

## Proof

- Harness asserts that the share copies hold the sources' bytes before the sheet shows (`example/__tests__/sharing/shareCopies.ios.harness.ts`, `example/__tests__/sharing/shareReceiver.android.harness.ts`), that `content://` sources are shared on Android (`example/__tests__/sharing/shareReceiver.android.harness.ts`) and a bundled asset is prepared there (`example/__tests__/sharing/shareProgress.android.harness.ts`), and that a failed copy presents no sheet (`example/__tests__/sharing/shareFaults.harness.ts`).
- On iOS, Harness checks that the bundled `Info.plist` is staged with the original's size and SHA-256 before presentation, then appears in the recorded share payload (`example/__tests__/sharing/shareCopies.ios.harness.ts`).
