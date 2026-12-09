# File requests cancel like Picker and Sharing, and settle after cleanup

`copy`, `move`, `hash`, `getSize`, `list`, and `listInfo` take an `AbortSignal` and follow ADR-0001, with native code deciding the outcome once. Unlike `share()`, which rejects as soon as a cancel is accepted while background cleanup continues, these requests reject `cancelled` only after their cleanup finishes. Because ADR-0027 expects callers to await one mutation before starting the next, settling after cleanup prevents a caller retrying immediately after `cancelled` from racing the cancelled request's own cleanup.

## Considered options

- **Reject as soon as cancel is accepted (like `share()`):** callers could receive `cancelled` and retry while a partial or temporary copy is still being removed.

## Consequences

- A move can be cancelled only while copying: once a cross-volume move starts removing its source it runs to completion, and a same-volume rename can be cancelled only before it starts (ADR-0022).
- Cancellation lands at the next 64 KiB chunk or next directory entry ("stops soon", not "stops at once"). On Android, provider reads open with a `CancellationSignal` so a stalled provider open can be interrupted.
- If cleanup fails, the request still rejects `cancelled` with the cleanup failure appended to the message, matching `publish()`.
- `remove` and whole-file reads and writes take no `AbortSignal`: a half-done delete or truncated write is worse than finishing, and streams already support cancellation.

## Proof

- Harness asserts that a cancelled `copy`, `move`, `hash`, `getSize`, `list`, or `listInfo` rejects `cancelled` (`example/__tests__/fileSystem/copyCancel.harness.ts`, `example/__tests__/fileSystem/moveCancel.harness.ts`, `example/__tests__/fileSystem/hashCancel.harness.ts`, `example/__tests__/fileSystem/directoryCancel.harness.ts`), leaves nothing at the destination on a cancelled copy or cross-volume move, lets a completed copy or move survive a late cancel, and appends a copy's cleanup failure to the `cancelled` message.
- Harness forces `EXDEV` and parks a directory move after removing the first source child (destination already holds both files); cancelling there lets the move finish removing the source, keep the full destination, and resolve with the updated URI (`example/__tests__/fileSystem/moveCancel.harness.ts`).
- Android Harness stalls a provider open and cancels: `copy` and `hash` reject `cancelled`, the provider sees its `CancellationSignal` cancelled, and no bytes are served (`example/__tests__/fileSystem/fileSystem.android.harness.ts`, `example/__tests__/fileSystem/hashCancel.android.harness.ts`).
