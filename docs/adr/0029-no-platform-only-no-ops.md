# No member is a no-op on one platform

No member may do nothing, or return `undefined`, because one platform lacks the concept (decided 2026-09-10). Either both platforms honour the concept the same way, or it is not in the API. We chose this after withdrawing two members: a per-entry backup flag that did nothing on Android became `noBackupDirectory`, a folder both platforms keep out of backups, and a media scanner that resolved `undefined` on iOS gave way to a gallery save that works on both, later the `Gallery` root.

## Consequences

- Storage-location getters are the only exceptions: `libraryDirectory` and the Android public directories such as `downloadDirectory` predate the rule, and `externalFilesDirectory` (`undefined` on iOS) was added under the same exception on 2026-09-15.
- An option one platform cannot honour rejects there rather than being ignored, with a capability flag for branching. An iOS Data Protection option would follow this too.
- `touch()` sets no creation time, because Android cannot. On iOS the kernel keeps the creation time no later than the modification time, so touching to an earlier time moves the creation time back to it.

## Proof

- Harness asserts that `externalFilesDirectory` is `undefined` on iOS and `libraryDirectory` on Android (`example/__tests__/fileSystem/fileSystem.ios.harness.ts`, `example/__tests__/fileSystem/FileSystemFactory.android.harness.ts`), that `touch()` sets the modification time, and that it leaves the creation time as it was for a later time while on iOS an earlier time becomes the creation time (`example/__tests__/fileSystem/housekeeping.harness.ts`). For the capability flag, it asserts that a background download start rejects `unsupported` where `Network.supportsBackgroundDownloads` is `false` (`example/__tests__/network/backgroundDownloadUnsupported.harness.ts`).
- Harness asserts that iOS rejects a well-formed `types` filter it cannot represent, such as `application/x-nitro-unrepresentable`, with `invalidArgument` before any chooser shows (`example/__tests__/picker/picker.ios.harness.ts`). Android accepts the same filter and passes it to its chooser (`PickerMimeType.kt`, ADR-0005). No option has a capability flag yet.
