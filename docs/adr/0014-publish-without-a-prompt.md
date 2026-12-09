# Publish puts a copy where the user can find it, with no prompt

`FileSystem.publish()` copies a file to a location visible in the system file browser without a user prompt, filling a common gap that prompt-based `Picker.exportFile()` cannot cover. Android inserts into the MediaStore Downloads collection, while iOS—which has no shared Downloads folder—copies into the app's Documents folder and requires both `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`. Without both iOS keys, `publish()` rejects `permissionDenied` rather than saving somewhere the Files app hides.

## Considered options

- **Android only:** breaks cross-platform parity (ADR-0029).
- **Widen `Gallery` to non-media files:** iOS Photos only accepts images and video, recreating the same platform gap.
- **Rely on `Picker.exportFile()` alone:** always shows a chooser prompt, which callers specifically need to avoid.

## Consequences

- **Uninstall lifetime:** the copy survives uninstall on Android (shared Downloads) and is removed with the app on iOS (app Documents).
- **Android below API 29:** inserting into Downloads requires legacy `WRITE_EXTERNAL_STORAGE`, which the library does not request; `FileSystem.supportsPublish` is `false` and `publish()` rejects `unsupported` (ADR-0029), whereas missing iOS `Info.plist` keys reject `permissionDenied` because the host app can supply them.
- **Name clashes:** both platforms append an automatic suffix (`report (1).pdf`) with no overwrite option, because Android cannot overwrite another app's Downloads file.

## Proof

- Harness asserts that the copy lands under `downloadDirectory` on Android and Documents on iOS, that repeated same-name publishes get ` (1)` and ` (2)` suffixes, that API 28 exposes `supportsPublish` as `false` and rejects `unsupported` (`example/__tests__/fileSystem/publish.harness.ts`), and that each missing iOS `Info.plist` key rejects `permissionDenied` (`example/__tests__/fileSystem/publish.ios.harness.ts`).
- Untested: visibility in the system file browser with no prompt and post-uninstall lifetime on both platforms (Harness checks only where the file lands, and no saved Argent test covers them).
