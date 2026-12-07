# Failed and cancelled imports settle after cleanup

A copy-mode import that fails reports its error only after its request-owned staging is removed. Before, the error came first and cleanup followed on the worker, so a caller that retried straight away, or a test that looked straight away, could still find the failed request's files. The failure is still decided first, so an abort during cleanup cannot replace it. This is the rule ADR 0017 set for file requests.

A cancellation follows the same rule once the import has started copying: the abort is accepted at once, the worker stops at its next check, removes its staging and then rejects `cancelled`. A cancellation before that point, while the chooser is on screen and nothing is staged, still rejects at once.

An Android export follows the same rule once its chooser returns (decided 2026-12-08). The system has already created the destination document, so an abort during the copy stops it at the next chunk, deletes the document and only then rejects `cancelled`. A failure is decided before the deletion, and a finished copy reserves its result as an import does before its rename, so a later abort cannot undo it. A result that arrives after an abort with the chooser up is left untouched: when the user confirmed overwriting, it may be their existing file. Before, the abort rejected at once while the whole file was still written into the destination, which the user could see, and deleted only afterwards. iOS writes nothing after its chooser, because UIKit copies the offered file itself, so an iOS export abort still rejects at once.

## Consequences

- If cleanup fails, the import still rejects with its own error, and the staging stays as the record the next import sweeps.
- A blocked provider open (Android) or file coordination (iOS) is cancelled, so the worker unwinds promptly. A provider that stalls in the middle of a read, or of an export's write, and ignores cancellation delays the `cancelled` answer until it returns, as for file requests (ADR 0017).
- The `beforeCleanup` hold parks before the caller hears of the failure. An abort wakes a pick parked at `beforeCopy` or `beforeCommit`, as a running copy notices it at its next check.

## Proof

- Harness asserts that a failed import settles only after its staging is empty, that a cancel after copying rejects `cancelled` with staging empty, and that a cancel with the chooser up rejects while the hold is still parked (`example/__tests__/picker/pickerHolds.harness.ts`, `example/__tests__/picker/pickerImport.harness.ts`, `example/__tests__/picker/picker.android.harness.ts`). It also asserts that a failing cleanup keeps the import's error and that the next import sweeps the leftover (`example/__tests__/picker/pickerFaults.harness.ts`).
- Harness asserts that an abort during a blocked provider open (Android) or file coordination (iOS) rejects `cancelled` promptly, with staging empty (`example/__tests__/picker/picker.android.harness.ts`, `example/__tests__/picker/picker.ios.harness.ts`).
- Harness asserts that an abort during an Android export's copy rejects `cancelled` only after the destination document is gone (`example/__tests__/picker/pickerExport.android.harness.ts`).
- Untested: a provider that stalls in the middle of a read.
- Untested on iOS: an abort while the renamed copy an export offers (when `suggestedName` differs) is staged rejects before that staging is removed, and the coordinated read for that copy is not handed the operation, so an evicted iCloud source keeps downloading after the abort. The staging is the library's own and the next import sweeps it.
