# Failed and cancelled imports settle after cleanup

Failed or cancelled copy-mode imports—and Android exports once the chooser returns—settle only after their request-owned staging or destination document is removed, extending ADR-0017 to Picker. The outcome is decided before cleanup or commit, so a cancel during cleanup cannot replace a failure, a finished copy cannot be undone by a late cancel, and a cancel while the chooser is still open rejects immediately because no copy has started. Settling after cleanup prevents an immediate retry from racing leftover staging or leaving a partial destination document visible during an Android export.

## Consequences

- **Cleanup failures:** the request still rejects with its original error, and leftover staging is swept by the next import (ADR-0007).
- **Late Android export result:** if the chooser returns after a cancel while it was open, the destination document is left untouched because the user may have confirmed overwriting an existing file.
- **Blocked provider I/O:** a blocked Android provider open or iOS file coordination is cancelled so the worker unwinds promptly; a provider stalling mid-read or mid-write delays `cancelled` until it returns (ADR-0017).
- **iOS exports:** UIKit copies the offered file itself after the chooser, so an iOS export cancel rejects immediately. When `suggestedName` differs, iOS stages a renamed copy before the chooser; cancelling during that pre-chooser staging rejects before cleanup (swept by the next import) and does not cancel its coordinated read, so an evicted iCloud source can finish downloading.

## Proof

- Harness asserts that a failed or cancelled import settles with staging empty, that a cancel while the chooser is open rejects immediately while the hold stays parked (`example/__tests__/picker/pickerHolds.harness.ts`, `example/__tests__/picker/pickerImport.harness.ts`, `example/__tests__/picker/picker.android.harness.ts`), and that a failing cleanup keeps the import's error and lets the next import sweep the leftover (`example/__tests__/picker/pickerFaults.harness.ts`).
- Harness asserts that cancelling a blocked Android provider open or iOS file coordination rejects `cancelled` promptly with staging empty (`example/__tests__/picker/picker.android.harness.ts`, `example/__tests__/picker/picker.ios.harness.ts`), and that cancelling an Android export during copy rejects `cancelled` only after the destination document is deleted (`example/__tests__/picker/pickerExport.android.harness.ts`).
- Untested: a provider stalling mid-read, and cancelling during iOS pre-chooser export staging when `suggestedName` differs.
