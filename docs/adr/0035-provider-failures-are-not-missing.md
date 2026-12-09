# A provider failure is not a missing document

On Android, a picked-folder entry is treated as missing only when the provider returns an answer real providers use for absent documents: no cursor, an empty cursor, or `IllegalArgumentException`. Every other failure rejects—`SecurityException` and `UnsupportedOperationException` as `permissionDenied`, and other exceptions or still-loading child listings as `ioError`. Treating provider errors as missing would cause `info()` to misreport existing entries, `remove({ idempotent: true })` to resolve without deleting, and `list()` to return partial folders.

## Considered options

- **Route every exception through the shared provider error mapper:** maps `IllegalArgumentException` to `invalidPath`, which breaks missing-entry detection on `ExternalStorageProvider`.
- **Wait for a loading listing to finish:** `exists`, `info()`, and `create()` are synchronous (ADR-0026) and cannot wait, so waiting would split semantics between sync and async calls and require an arbitrary timeout.
- **Reject when a post-rename name check gets no answer:** the rename already completed and cannot be undone, so rejecting would contradict disk state.

## Consequences

- **Ambiguous provider responses:** no cursor (including a dead provider process) and `IllegalArgumentException` can still mask a failure because providers also return them for absent documents; ADR-0034 guards the destructive overwrite case.
- **Non-throwing getters and best-effort progress:** sync property getters never throw (`exists` reads `false`; `size`, `type`, and `modificationTime` read `undefined`, matching iOS—use `info()` to distinguish a failure from missing), `ContentResolver.getType` swallows provider exceptions internally, and progress-total size walks yield an unknown total rather than rejecting.
- **Loading cloud folders:** a still-loading listing rejects `ioError` across `list()`, `listInfo()`, and child-name lookups, so apps retry an uncached cloud folder once the provider finishes loading.
- **Post-create name confirmation:** a different confirmed name rejects `alreadyExists` and no answer rejects with the query's code or `ioError`; in both cases the newly created document is deleted first (naming it in the error if deletion fails).
- **Post-rename name confirmation:** after a completed rename or overwriting-copy install (ADR-0018), a different confirmed name rejects `ioError` naming the kept entry without changing the object's `uri`, while no answer resolves so the outcome matches disk state (ADR-0022).

## Proof

- Android Harness asserts in `example/__tests__/fileSystem/providerFaults.android.harness.ts`: a throwing metadata query makes `info()` throw `ioError`, `remove()` (with or without `idempotent`) and overwriting folder `copy` reject `ioError` with entries intact, and sync getters read `false`/`undefined` (while no cursor makes `info()` report missing); a loading folder rejects `ioError` for `list()`, `listInfo()`, and `createFile()` without creating anything; an unanswered or `SecurityException`-denied post-create name check throws `ioError`/`permissionDenied` and deletes the new document (naming it if deletion fails); a rename completed under another name rejects `ioError` naming it with `uri` unchanged; an unanswered post-rename or post-install name check resolves; and a folder copy whose progress walk fails metadata resolves with no total.
- Android Harness asserts that an overwriting copy installed under another provider name rejects naming the kept copy (`example/__tests__/fileSystem/copyPickedFailure.android.harness.ts`).
- Untested: `permissionDenied` from a metadata query outside post-create name checks, `IllegalArgumentException` treated as missing, a different name after create, a failed size read for single-file progress, and a provider stream for `bytes()`, `text()`, or `base64()` that never ends (`content://` reads have no size cap, unlike `file://`'s 2 GiB cap).
