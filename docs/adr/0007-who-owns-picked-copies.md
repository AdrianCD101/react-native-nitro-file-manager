# Who owns picked copies

A finished import belongs to the caller: the library never deletes it by age, because only the caller knows when it has finished with it. Unfinished work belongs to the library: it lives in a separate staging area, all selected files are published together or none are, and leftovers are swept on a later import. Empty import folders also belong to the library and are swept the same way (decided 2026-10-01). Callers never need to know the folder layout or remove library folders themselves.

This is the opposite of share copies, which the library deletes (see ADR-0012).

## Proof

- Harness asserts that a later import keeps an earlier finished copy and removes abandoned staging and a deleted copy's empty folders (`example/__tests__/picker/pickerImportFolderSweep.harness.ts`), and that a failed or cancelled multi-file import publishes nothing (`example/__tests__/picker/pickerImport.harness.ts`, `example/__tests__/picker/pickerHolds.harness.ts`).
