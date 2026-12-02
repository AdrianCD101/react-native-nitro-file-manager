# Android content URIs cover the app's own storage

On Android the `FileProvider` behind `File.contentUri()` and `Sharing.openWith()` maps four roots: the
app's files, cache, external files and external cache directories (decided 2026-12-01, before the
first release). A `file://` file anywhere else, `noBackupDirectory` included, rejects
`invalidArgument`. It used to map `<root-path path="/">`, which Android's security guidance names as
the configuration to avoid: it puts the app's databases, preferences, native libraries and
`/sdcard` inside the grant surface, and as a library the configuration ships in every consumer's
app. Narrowing after 1.0 would be a breaking change. Widening would not.

## Considered options

- **Keep `<root-path>` and document it.** Every consumer's app would carry a configuration that
  Android's guidance and security scanners flag.
- **Make `contentUri()` copy into a narrow staging directory.** That is unbounded work, so it would
  turn async (ADR-0026), and its copies would need a lifecycle like share copies (ADR-0012).

## Consequences

- `FileProvider` has no element for `no_backup/`, so a file in `noBackupDirectory` cannot be handed
  over in place. `Sharing.share()` still works, because it copies first (ADR-0009).
- `FileProvider` maps external files and external cache on the primary volume only, so a file on a
  secondary volume from `externalFilesDirectories`, such as an SD card, rejects too.
- iOS returns the file URL for any file, so the platforms differ here, and the README says so. This
  is a rejection, not a silent no-op, so ADR-0029 holds.
- The four roots are whole directories, not the narrow subdirectories the guidance prefers, because
  the API hands over files the caller placed anywhere in its own storage.

## Proof

- Android Harness asserts that `contentUri()` on a file in `documentDirectory`, `cacheDirectory`,
  `externalFilesDirectory` and `externalCacheDirectory` returns
  `content://<applicationId>.nitrofilemanager.fileprovider/` followed by that directory's root
  name (`files`, `cache`, `external_files`, `external_cache`) and the file's path inside it, and
  that the file reads back through that URI. It asserts that `contentUri()` on an existing file in
  `noBackupDirectory` throws `invalidArgument` with FileProvider's refusal naming the file, and
  leaves the file as it was (`example/__tests__/fileSystem/housekeeping.android.harness.ts`).
- Android Harness asserts that `Sharing.openWith()` rejects a missing file in `noBackupDirectory` with
  `notFound`, and an existing one with `invalidArgument` naming the file, with no presentation
  pending before the call (`example/__tests__/sharing/openProviderRoots.android.harness.ts`).
- Jest asserts that the provider paths are exactly the four roots, each with `path="."`, because
  FileProvider skips an element it does not know (`example/__tests__/unit/androidManifest.test.ts`).
- Android Harness shares a file from `noBackupDirectory` to the in-repo receiver, which reads the
  original bytes (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- iOS Harness asserts that `contentUri()` returns the file's own `file://` URI
  (`example/__tests__/fileSystem/fileSystem.ios.harness.ts`).
- Untested: a file on a secondary volume. The emulator has none.
