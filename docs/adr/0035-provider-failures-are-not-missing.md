# A provider failure is not a missing document

On Android, a picked-folder entry reads as missing only when the provider gives an answer that real providers give for a document that is gone: no cursor, a cursor with no row, or `IllegalArgumentException` (decided 2026-11-27). Every other failed answer rejects. `SecurityException` and `UnsupportedOperationException` reject `permissionDenied`, any other exception rejects `ioError`, and a child listing that is still loading rejects `ioError`. Before, every exception but `SecurityException` read as missing and a loading listing was taken as complete, so `info()` reported an existing folder as missing, `remove({ idempotent: true })` resolved with nothing removed, and `list()` resolved with part of a folder.

## Considered options

- **Send every exception through the shared provider mapping.** It maps `IllegalArgumentException` to `invalidPath`, but `ExternalStorageProvider` throws that for a missing document, so a missing entry would stop reading as missing.
- **Wait for a loading listing to finish.** `exists`, `info()` and `create()` are synchronous (ADR-0026) and cannot wait on a provider. A wait could cover only `list()` and `listInfo()`, so one provider answer would have two outcomes, and the wait would need a time limit.
- **Reject when the name check after a rename gets no answer.** The rename already happened and cannot be undone, so the call would report a failure for a change that is in place.

## Consequences

- No cursor and `IllegalArgumentException` can still hide a failure, because a provider may give either for both. Android itself answers no cursor when it cannot reach the provider's process, so a provider that died still reads as missing. ADR-0034 covers the one case where that removed data.
- The metadata getters never throw. On a provider failure `exists` reads `false`, and `size`, `type` and `modificationTime` read `undefined`, as on iOS. `info()` is the call that tells a failure from a missing entry. A size read only to report progress is best-effort too: a failed read gives an unknown total, not a rejection.
- A folder the provider is still loading rejects `ioError` for every request that lists it: `list()`, `listInfo()`, and any call that finds a child by name. The library does not wait, so the app calls again. An app's first listing of a cloud folder that is not cached can fail until the provider finishes.
- After a create, the provider must confirm the name. A different name rejects `alreadyExists`, as before. No answer rejects with the failed query's code, or `ioError` when the provider gave no name. In both cases the new document is deleted first, and if that delete fails the message names what is left.
- After a rename that worked (the install of an overwriting copy, or a rename inside one folder), only an answer with a different name rejects: `ioError`, with the entry kept under the provider's name and that name in the message. A name check that gets no answer resolves, so the result the caller sees matches what happened, as ADR-0022 has it for a late cancel.
- `ContentResolver.getType` catches every provider exception and returns null, so a type read through it cannot follow this rule.

## Proof

- Android Harness makes one metadata query throw, through the example provider's `next-metadata` fault. It asserts that `info()` throws `ioError`, that `remove()` rejects `ioError` and keeps the entry, with or without `idempotent`, and that an overwriting folder `copy` onto an existing destination rejects `ioError` with both trees kept. `exists` reads `false` and the other getters read `undefined`. With no cursor instead, `info()` reads missing (`example/__tests__/fileSystem/providerFaults.android.harness.ts`).
- The same suite asserts that a folder still loading rejects `ioError` for `list()`, `listInfo()` and `createFile()`, and that nothing is created.
- It asserts that a name check after a create that gets no answer throws `ioError` and deletes the new document, that one the provider denies with `SecurityException` throws `permissionDenied` and deletes it too, and that the message names the document when the delete fails.
- It asserts that a rename the provider completes under another name rejects `ioError` with that name in the message, that the entry stays under it, and that the object's `uri` is unchanged.
- It asserts that a name check that gets no answer resolves, after a rename and after an overwriting copy's install, and that a folder copy whose progress walk fails a metadata query resolves with no total.
- Android Harness asserts that an overwriting copy whose install the provider completes under another name rejects with that name in the message and keeps the copy under it (`example/__tests__/fileSystem/copyPickedFailure.android.harness.ts`).
- Untested: `permissionDenied` from a metadata query other than the name check after a create, `IllegalArgumentException` read as missing, a different name after a create, and a failed size read for one file's progress.
- Untested: a provider whose stream for `bytes()`, `text()` or `base64()` never ends. A `content://` read has no size limit, where a `file://` read stops at 2 GiB.
