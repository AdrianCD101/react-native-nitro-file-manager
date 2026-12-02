# A Directory destination taken as missing is never replaced

On Android, when a folder `copy` or `move` finds its Directory destination missing, the request may create that folder but never removes or replaces it, whatever `overwrite` says, on every backend including `file://` (decided 2026-11-27). An existing directory never resolves to itself: it receives a child named after the source. So replacing the destination itself is never a correct result, and the only way to reach it is a wrong "missing". A picked folder that exists can read as missing: when its metadata query returns no cursor, or when its parent's listing leaves it out. When this was decided, a query that threw and a listing still loading read as missing too; ADR-0035 has those reject. With `overwrite`, one such answer deleted the folder and everything in it as soon as the next query answered.

## Considered options

- **Tell a provider failure apart from a missing document.** This cannot close the gap on its own. `DocumentsProvider` answers a missing document with no cursor, and `ExternalStorageProvider` throws `IllegalArgumentException` for one, so a failure and a missing document can give the same answer. A listing that leaves a folder out without saying it is still loading reports no failure at all. ADR-0035 decides how a failed query reads; this rule holds either way.
- **Ask the provider again just before removing.** The second answer can be wrong too, so the remove would still rest on one answer.

## Consequences

- A destination that turns out to exist rejects `alreadyExists`, the code the call gives without `overwrite`. Nothing in it changes, and a move leaves its source where it was. If the wrong answer lasts the whole request, the outcome may differ: the provider may refuse to create the folder, or keep the new folder or the renamed source under another name. Nothing in the destination is removed.
- A destination that really is missing is written in place, as a copy without `overwrite` is. ADR-0018's swap protects old content, and here there is none. A failed or cancelled request removes the folder it created before it settles (ADR-0017).
- The rule sits where the destination is resolved (`FileSystemRelocation.resolve`), so `file://` follows it too. There "missing" comes only from `ENOENT`, so the folder can appear during the request only through another writer, which ADR-0027 leaves to the caller. Such a request now rejects `alreadyExists` instead of replacing what the other writer made.
- iOS reads "missing" only from `ENOENT`, so neither provider answer exists there, and its relocation is unchanged. Only ADR-0027's second writer remains.
- On `file://` a move ends in a rename, and a rename replaces an empty folder. An empty folder that another writer makes between the destination check and the rename is replaced, on both platforms. Nothing in it is lost, ADR-0027 leaves concurrent writers to the caller, and only a deliberately paused move can show the window, so no step guards it.
- ADR-0031 has the hazard search reject when the provider cannot answer. The destination's existence cannot be handled that way, because no cursor is also a provider's answer for a missing document, so the request gives up `overwrite` instead.

## Proof

- Android Harness checks that `copy` and `move` with `overwrite` reject `alreadyExists` and preserve both trees when the destination's metadata query returns no cursor, and that `copy` does when the parent's listing leaves the destination out. A metadata query that throws rejects `ioError` instead, with both trees preserved (ADR-0035). It also checks that `copy` and `move` create a genuinely missing destination with the source's contents for both picked folders and `file://` (`example/__tests__/fileSystem/providerFaults.android.harness.ts`).
- Android Harness holds a `file://` `copy` or `move` with `overwrite` just after it resolves the destination as missing. A second writer creates that directory while the request is held. The test checks that the request rejects `alreadyExists`, preserves the second writer's directory and file, and leaves the source in place (`example/__tests__/fileSystem/relocationHazards.android.harness.ts`).
- Harness checks that a stopped or failed folder copy removes the destination it created before settling (`example/__tests__/fileSystem/copyCancel.harness.ts`).
- Untested: a wrong provider answer that lasts the whole request. Every provider fault fires once.
