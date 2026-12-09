# A started rename wins over a late cancel

A `move` discovers it crosses volumes only when its OS rename fails with `EXDEV`, which leaves disk state unchanged, so committing before the rename would make the fallback cross-volume copy uncancellable. Instead, `move` checks for cancel right before the rename and commits a completed rename even if a cancel arrived while it ran. This is a narrow exception to ADR-0001's "decides it once" rule: an accepted cancel can be overridden so the caller's result still matches what happened on disk.

## Considered options

- **Commit before the rename and undo on `EXDEV`:** a cancel arriving during the committed window is dropped and never signals an Android provider read, leaving the fallback copy uncancellable.
- **Hold the cancel handle's lock through the rename:** `cancel()` runs on the JS thread and would block on disk I/O.
- **Predict volumes from device numbers before renaming:** on Android 11+, `Android/data` is bind-mounted with the cache's device number yet still fails rename with `EXDEV`, leaving that fallback copy uncancellable.

## Consequences

- Only a single atomic step that either completes or changes nothing may commit this way; a move that first clears a non-empty destination folder commits before clearing it, so cancelling before then still rejects `cancelled`.
- A same-volume move can be cancelled only before its rename starts; a cancel during the rename resolves with the moved entry.
- A rename inside one Android picked folder is known to stay on one volume before any I/O, so it commits normally before its first change.

## Proof

- Harness asserts in `example/__tests__/fileSystem/moveCancel.harness.ts`: a cross-volume `move` (forced `EXDEV`) can be cancelled mid-copy and rejects `cancelled`; an already-aborted signal rejects `cancelled`; a completed move (renamed or copied) survives a late cancel; cancelling while parked immediately after the OS rename returns still resolves and updates the entry's URI (testing the race at syscall return, not inside the syscall); and when overwriting a non-empty destination tree, cancelling before the removal commit leaves both trees intact while cancelling after removing the first child lets the move finish.
- Untested: a cancel reaching native code before a rename starts on `file://` or inside one Android picked folder (no hold parks before the rename), and the Android 11+ `Android/data` bind-mount `EXDEV` path.
