# Android content URIs cover the app's own storage

Android's `FileProvider` behind `File.contentUri()` and `Sharing.openWith()` exposes only the app's four primary storage roots—internal files, internal cache, primary external files, and primary external cache—rejecting `file://` paths anywhere else (including `noBackupDirectory`) with `invalidArgument`. Mapping `<root-path path="/">` would expose the app's databases, preferences, native libraries, and `/sdcard` inside every consumer app's grant surface, which Android's security guidance and scanners flag. Keeping the roots narrow is safe by default, and widening later is additive whereas narrowing would be breaking.

## Considered options

- **Map `<root-path path="/">` and document the risk:** ships a security-flagged provider configuration into every consumer app.
- **Copy into a temporary cache directory on `contentUri()`:** unbounded I/O would force `contentUri()` async (ADR-0026) and require a sweep lifecycle like share copies (ADR-0012).

## Consequences

- `FileProvider` has no element for `no_backup/` and only maps primary-volume external storage, so files in `noBackupDirectory` or secondary `externalFilesDirectories` (e.g. an SD card) cannot be opened in place (`Sharing.share()` still works because it copies first, ADR-0009).
- iOS returns the `file://` URL for any file; Android rejecting outside its four roots rather than silently no-oping satisfies ADR-0029.
- Mapping whole root directories (rather than narrow subdirectories) is accepted so callers can open files placed anywhere inside their own storage.

## Proof

- Android Harness asserts `contentUri()` returns the expected `files`, `cache`, `external_files`, and `external_cache` URIs (readable back) and throws `invalidArgument` on an existing `noBackupDirectory` file leaving it intact (`example/__tests__/fileSystem/housekeeping.android.harness.ts`), that `Sharing.openWith()` rejects a missing `noBackupDirectory` file with `notFound` and an existing one with `invalidArgument` with no active session (`example/__tests__/sharing/openProviderRoots.android.harness.ts`), and that `Sharing.share()` still shares a `noBackupDirectory` file (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Jest asserts the provider XML declares exactly the four roots with `path="."` (`example/__tests__/unit/androidManifest.test.ts`), and iOS Harness asserts `contentUri()` returns the file's `file://` URI (`example/__tests__/fileSystem/fileSystem.ios.harness.ts`).
- Untested: a file on a secondary external volume (the emulator has none).
