# Share copies every file before the sheet opens

`share()` copies every file into library-owned share copies before showing the share sheet, accepting any readable source (including `content://` documents and bundled assets). If any copy fails, the request rejects before the sheet opens. Copying upfront insulates receiving apps from later caller edits or deletes, lets every readable source share uniformly through the share cache, and fails fast before presenting broken items.

## Considered options

- **Pass `content://` through unchanged and reject bundled assets:** forces callers to handle source-type differences and fails for sources outside the app's `FileProvider` roots (ADR-0039).
- **Custom iOS `NSItemProvider` file representation:** consumers such as Save to Files request a copy that Foundation deletes as soon as the load completion returns, before the activity opens it.

## Proof

- Harness asserts that share copies hold the sources' bytes before the sheet shows (`example/__tests__/sharing/shareCopies.ios.harness.ts`, `example/__tests__/sharing/shareReceiver.android.harness.ts`), that Android shares `content://` sources (`example/__tests__/sharing/shareReceiver.android.harness.ts`) and prepares a bundled asset (`example/__tests__/sharing/shareProgress.android.harness.ts`), and that a failed copy shows no sheet (`example/__tests__/sharing/shareFaults.harness.ts`).
- On iOS, Harness asserts that the bundled `Info.plist` is prepared as a share copy with the original's size and SHA-256 before the session starts, then appears in the recorded share payload (`example/__tests__/sharing/shareCopies.ios.harness.ts`).
