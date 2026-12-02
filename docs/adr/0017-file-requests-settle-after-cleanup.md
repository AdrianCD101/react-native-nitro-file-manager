# File requests cancel like Picker and Sharing, and settle after cleanup

`copy`, `move`, `hash`, `getSize`, `list` and `listInfo` take an `AbortSignal` and follow ADR-0001: a hidden native operation alone decides the result, and a request that already finished stays finished (decided 2026-10-08). Unlike `share()`, which rejects as soon as an abort is accepted while cleanup goes on, these reject `cancelled` only after their cleanup has finished. We chose this because ADR-0027's mutation-ordering rule tells callers to await one mutation before starting the next, so a caller that retries straight after `cancelled` must not race the cleanup of the cancelled copy.

## Considered options

- **Reject as soon as the abort is accepted, as `share()` does.** The caller would see `cancelled` while a partial or temporary copy was still being removed.

## Consequences

- A move can be cancelled only while it copies. Once a cross-volume move starts removing its source, it completes or fails as before. A same-volume move is one rename and can be cancelled only before it starts.
- A stop lands at the next 64 KiB chunk or the next entry, so the docs promise "stops soon", not "stops at once". On Android, provider reads are opened with a `CancellationSignal` so a stalled download can be interrupted.
- If cleanup fails, the request still rejects `cancelled`, with the cleanup failure in the message, as Publish does.
- `remove` and the whole-file reads and writes take no signal. A half-done delete or a truncated write is worse than finishing, and streams already cancel.

## Proof

- Harness asserts that a stopped `copy`, `move`, `hash`, `getSize`, `list` or `listInfo` rejects `cancelled` (`example/__tests__/fileSystem/copyCancel.harness.ts`, `example/__tests__/fileSystem/moveCancel.harness.ts`, `example/__tests__/fileSystem/hashCancelHarnessSupport.ts`, `example/__tests__/fileSystem/directoryCancel.harness.ts`), that nothing is left at the destination when a stopped copy or cross-volume move rejects, that a completed copy or move survives a late abort, and that a copy's cleanup failure is appended to the `cancelled` message.
- Harness forces `EXDEV` and parks a directory move after it removes the first source child. The destination already has both files and the source still has one. An abort there lets the move finish removing the source, keep the full destination, and resolve with the entry's URI updated (`example/__tests__/fileSystem/moveCancel.harness.ts`).
- Android Harness stalls a provider open, then aborts: `copy` and `hash` reject `cancelled`, the provider sees its open cancelled through the signal, and no bytes are served (`example/__tests__/fileSystem/fileSystem.android.harness.ts`, `example/__tests__/fileSystem/hashCancel.android.harness.ts`).
