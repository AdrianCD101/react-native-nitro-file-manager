# Callers order their own mutations

The library does not serialize work on one file. A caller awaits each mutation before starting another operation on the same location, including through another object for the same URI. The async queue does not order synchronous calls or writers outside the library. Whole-file writes give no atomic replacement and no rollback: replacing truncates, appending keeps the contents, and a failed write can leave a partial file. This was decided before ADRs; the reason was not recorded.

## Consequences

- ADR-0017 settles a cancelled request only after its cleanup, so a caller that retries straight after `cancelled` follows this rule without racing that cleanup.
- Overwriting copies are the exception: they swap in at the end (ADR-0018).
- An atomic whole-file write reopens this ADR.

## Proof

- Harness asserts that a replacing write truncates and an appending write keeps the contents (`example/__tests__/fileSystem/File.harness.ts`).
- No test covers overlapping mutations on one file: the library promises nothing about their outcome, so there is nothing to assert.
- Untested: a whole-file write that fails part-way and leaves part of its bytes. No seam fails a `File` write after some bytes are written.
