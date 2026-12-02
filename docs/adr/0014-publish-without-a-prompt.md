# Publish puts a copy where the user can find it, with no prompt

`FileSystem.publish()` copies a file to where the user can find it in the system file browser, with no prompt (decided 2026-10-07). It was the most requested gap in other file libraries. On Android it inserts into the MediaStore Downloads collection. iOS has no shared Downloads folder, so it copies into the app's Documents folder, which the Files app shows under "On My iPhone" only when the host app sets `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`; without both keys the call rejects `permissionDenied` rather than saving somewhere the user cannot see. This replaces an earlier rule that public-directory writes were outside v1 scope.

## Considered options

- **Android only.** Breaks ADR-0029: the member would do nothing on iOS.
- **Widen `Gallery` to any public collection.** iOS could only ever take images and video, so it breaks the same rule in a less obvious way.
- **Decline and point at `Picker.exportFile`.** It always needs a prompt, which is the very thing users asked to avoid.

## Consequences

- The copy's lifetime differs: on Android it survives uninstall, on iOS it is deleted with the app, because Documents belongs to the app. Both reach the user, so parity holds; it is documented.
- Below Android API 29 the insert needs `WRITE_EXTERNAL_STORAGE`. The library does not request it and rejects `unsupported`, as `Gallery` does, and `FileSystem.supportsPublish` is `false` there (decided 2026-12-01). Until then the rejection was `permissionDenied`, which sent apps to request a permission that changes nothing; callers branch on the code, not the message, and ADR-0029 asks for a capability flag where a platform cannot do something. Only the `1.0.0-next.1` prerelease shipped `permissionDenied`. A missing iOS host key still rejects `permissionDenied`: the host can fix that.
- A name clash gets an automatic suffix (`report (1).pdf`) on both platforms. There is no overwrite: on Android an app cannot overwrite a Downloads file another app made, so overwrite would behave differently on each platform.

## Proof

- Harness asserts that the copy appears under `downloadDirectory` on Android and in Documents on iOS, that three same-name publishes get ` (1)` and ` (2)` suffixes, and `unsupported` with `supportsPublish` `false` on API 28 (`example/__tests__/fileSystem/publish.harness.ts`), and `permissionDenied` for each missing iOS host key (`example/__tests__/fileSystem/publish.ios.harness.ts`).
- Untested: that the copy is visible in the system file browser with no prompt, and what happens to it on uninstall, kept on Android and removed with the app on iOS. Both need the real OS, and no saved Argent test checks them; Harness checks only where the file lands.
