# A Directory destination taken as missing is never replaced

On Android, when a folder `copy` or `move` sees a `Directory` destination as missing, it clears `overwrite` for that request on every backend (including `file://`), creating the folder without ever removing or replacing it. Because an existing `Directory` destination receives a child named after the source rather than being replaced itself, replacing the destination itself can only happen after a false "missing" answer. Even with ADR-0035 rejecting provider errors, an existing picked folder can still read as missing (no cursor or omitted from its parent's listing), and allowing `overwrite` there would delete the entire folder once the next query answers.

## Considered options

- **Rely solely on distinguishing provider failures from missing documents (ADR-0035):** cannot close the gap alone, because providers return no cursor or `IllegalArgumentException` for genuine missing documents and an incomplete listing reports no error at all.
- **Re-query right before removing:** the second query can return the same wrong answer, leaving deletion dependent on one provider response.

## Consequences

- **False-missing outcomes:** a destination that turns out to exist rejects `alreadyExists` with both trees intact and a move's source untouched; if the wrong answer persists through creation, the provider may refuse creation or rename the new entry, still deleting nothing in the existing destination.
- **Genuinely missing destinations:** created in place without ADR-0018's overwrite swap (there is no old content to protect) and removed before settling on failure or cancel (ADR-0017).
- **Concurrent-writer `file://` boundary:** because the guard lives in Android's destination resolver (`FileSystemRelocation.resolve`), Android `file://` rejects `alreadyExists` if another writer creates a non-empty directory after `ENOENT`, while iOS has no provider faults and leaves concurrent writers to ADR-0027 (identical for properly ordered callers under ADR-0027, so ADR-0029 holds). On both platforms, a `file://` move's OS rename can still replace a concurrently created empty folder.
- **Contrast with ADR-0031:** hazard searches reject on no cursor, whereas destination existence treats no cursor as missing (ADR-0035) and gives up `overwrite` instead.

## Proof

- Android Harness asserts that `copy` and `move` with `overwrite` reject `alreadyExists` and keep both trees when a destination metadata query returns no cursor (and `copy` when omitted from its parent listing), that a throwing metadata query rejects `ioError` keeping both trees (ADR-0035), and that genuinely missing picked-folder and `file://` destinations are created with the source's contents (`example/__tests__/fileSystem/providerFaults.android.harness.ts`).
- Android Harness holds a `file://` `copy` or `move` with `overwrite` after resolving the destination as missing while a second writer creates that directory, asserting `alreadyExists` with both directories intact (`example/__tests__/fileSystem/relocationHazards.android.harness.ts`).
- Harness asserts that a cancelled or failed folder copy removes the destination it created before settling (`example/__tests__/fileSystem/copyCancel.harness.ts`).
- Untested: a wrong provider answer lasting the entire request (test faults fire once).
