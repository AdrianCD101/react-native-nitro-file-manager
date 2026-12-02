# A started rename wins over a late cancel

A `move` learns that it crosses volumes only when its rename fails with `EXDEV`, a failure that changes nothing. So it cannot commit before the rename, as an earlier plan had it: a cross-volume move would then copy with no way to cancel it (decided 2026-11-24). Instead it checks for a cancel right before the rename, and a rename that completed commits even if a cancel arrived while it ran. This is a narrow exception to ADR 0001's "decides it once": a cancel can be accepted and then overridden, but the result the caller sees still matches what happened on disk, which is what ADR 0001 protects.

## Considered options

- **Commit before the rename and undo the commit on `EXDEV`.** A cancel that arrives while the request is committed is dropped, and on Android it never signals the provider read, so the fallback copy could not be cancelled.
- **Hold the operation's lock through the rename.** `cancel()` runs on the JS thread and would wait on disk I/O; that lock is meant to be short and never cover I/O.
- **Predict the volume from device numbers before renaming.** On Android 11 and later, `Android/data` is bind-mounted: it shares the cache's device number, yet a rename between them still fails with `EXDEV`, so that move would copy with no way to cancel it.

## Consequences

- Only a single step that either completes or changes nothing may commit this way. A move that must first clear a non-empty folder commits normally before clearing it, so a cancel before then still rejects `cancelled`.
- A same-volume move can be cancelled only until just before its rename. A cancel during the rename is too late, and the move resolves.
- A rename inside one Android picked folder is known to be a rename before any I/O, so it commits normally before its first change.

## Proof

- Harness asserts that a move forced across volumes (its rename fails with `EXDEV`) can still be stopped and rejects `cancelled`, that an already-aborted signal rejects `cancelled`, and that a completed move, renamed or copied, survives a late abort (`example/__tests__/fileSystem/moveCancel.harness.ts`).
- Harness parks immediately after the OS rename succeeds, before native code commits it. The destination already holds the source bytes; an abort at that point still resolves and updates the moved entry's URI. The pause tests the race at the syscall's return, not inside the syscall (`example/__tests__/fileSystem/moveCancel.harness.ts`).
- Harness also overwrites a non-empty destination tree. An abort before the removal commit rejects `cancelled` with both trees intact; an abort after the first destination child is removed lets the move finish, leaving only the source tree at the destination (same suite).
- Untested: an abort that reaches native before a rename starts, on `file://` or inside one Android picked folder. An already-aborted signal rejects in JS, and no hold parks before the rename. Also untested: the `Android/data` bind mount that refuses a rename with `EXDEV`.
