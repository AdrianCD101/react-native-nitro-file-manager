# No member is a no-op on one platform

No member may do nothing, or return `undefined`, because one platform lacks the concept (decided 2026-09-10). Either both platforms honour the concept the same way, or it is not in the API. We chose this after withdrawing two members: a per-entry backup flag that did nothing on Android became `noBackupDirectory`, a folder both platforms keep out of backups, and a media scanner that resolved `undefined` on iOS gave way to a gallery save that works on both, later the `Gallery` root.

## Consequences

- Storage-location getters are exceptions, beside the watch events below: `libraryDirectory` and the Android public directories such as `downloadDirectory` predate the rule, and `externalFilesDirectory` (`undefined` on iOS) was added under the same exception on 2026-09-15.
- An option one platform cannot honour rejects there rather than being ignored, with a capability flag for branching. An iOS Data Protection option would follow this too.
- `touch()` sets no creation time, because Android cannot. On iOS the kernel keeps the creation time no later than the modification time, so touching to an earlier time moves the creation time back to it.
- No entry reports a creation time (decided 2026-12-01). `creationTime` on entries and in `info()` was always `undefined` on Android, because Linux `stat` has no birth time and `android.system.Os` has no `statx`, so it was removed before the first release. Adding it back later, once both platforms can read it, is additive.
- Watching has three exceptions, kept because each follows from what the OS reports and the event still means the same thing on both platforms (decided 2026-12-01):
  - `WatchEvent.newTarget` is set only on Android. Android's inotify pairs the two halves of a move inside the watched directory, so the library reports one `renamed` with `newTarget`. iOS watches a directory through one kqueue vnode source, which says only that the directory's entries changed; the library diffs listings by name and cannot pair a vanished name with a new one.
  - So iOS reports a move inside a watched directory as `deleted` then `created`. Inventing a pairing from names would misreport a delete and an unrelated create in one debounce window.
  - A child's `modified` is reported only on Android. inotify on a directory reports writes to its children; the iOS vnode source on a directory does not, and a source per child would hold a descriptor for every file in the folder.

## Proof

- Harness asserts that `externalFilesDirectory` is `undefined` on iOS and `libraryDirectory` on Android (`example/__tests__/fileSystem/fileSystem.ios.harness.ts`, `example/__tests__/fileSystem/FileSystemClient.android.harness.ts`), and that `touch()` sets the modification time (`example/__tests__/fileSystem/housekeeping.harness.ts`). Since 2026-12-01 no entry or `info()` snapshot has a `creationTime` (`example/__tests__/fileSystem/File.harness.ts`, `example/__tests__/fileSystem/Directory.harness.ts`), so the `touch()` creation-time consequence above is no longer observable through the API. For the capability flag, it asserts that a background download start rejects `unsupported` where `Network.supportsBackgroundDownloads` is `false` (`example/__tests__/network/backgroundDownloadUnsupported.harness.ts`).
- Harness asserts that iOS rejects a well-formed `types` filter it cannot represent, such as `application/x-nitro-unrepresentable`, with `invalidArgument` before any chooser shows (`example/__tests__/picker/picker.ios.harness.ts`). Android accepts the same filter and passes it to its chooser (`PickerMimeType.kt`, ADR-0005). No option has a capability flag yet.
