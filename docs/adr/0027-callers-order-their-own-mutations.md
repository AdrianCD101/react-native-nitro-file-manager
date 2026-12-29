# Callers order their own mutations

The library does not serialize concurrent mutations on the same path; callers must await each mutation before starting another request on that location, including through a separate `File` or `Directory` instance for the same URI. Whole-file writes truncate on replace or append in place with no atomic swap or rollback, so a failed write can leave partial bytes. Leaving ordering to callers matches OS filesystem semantics and avoids per-path lock tables, URI-alias coordination, and extra temporary-file overhead on every write.

## Consequences

- Cancelled requests settle only after cleanup (ADR-0017), so a caller retrying immediately after `cancelled` follows this rule without racing that cleanup.
- Overwriting copies are the exception: they swap in at the end (ADR-0018).
- Resuming a download is an exception: `resumeDownload()` takes the partial file over from a download that still writes it, by cancelling that download and waiting until it has stopped. Callers cannot always order the two, because resume data arrives while the download runs (ADR-0024) and a JS reload leaves the download running with nothing to await (ADR-0003); a partial file's unique name makes one small registry enough.
- Adding atomic whole-file writes would reopen this ADR.

## Proof

- Harness asserts that a replacing write truncates and an appending write keeps existing contents (`example/__tests__/fileSystem/File.harness.ts`), and that parallel mutations on distinct files and parallel reads of one file do not interfere (`example/__tests__/fileSystem/concurrency.harness.ts`).
- Untested: a whole-file write failing mid-way and leaving partial bytes (no seam fails a `File` write mid-write). Overlapping mutations on one path have no guaranteed outcome to assert.
