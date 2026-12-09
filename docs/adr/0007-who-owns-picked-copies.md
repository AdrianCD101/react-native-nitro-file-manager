# Callers own finished imports; the library owns staging

A finished import belongs to the caller and is never deleted by age (unlike share copies in ADR-0012), because only the caller knows when it is done with the file. Unfinished work stays in library-owned staging—all picked files in a multi-file pick are handed over together or none are—and a later import sweeps abandoned staging as well as empty import folders left behind after a caller deletes an import. Keeping empty folders and staging under library cleanup lets callers delete imported files without knowing or removing the internal folder layout.

## Proof

- Harness asserts that a later import preserves an earlier finished import while sweeping abandoned staging and a deleted import's empty folders (`example/__tests__/picker/pickerImportFolderSweep.harness.ts`), and that a failed or cancelled multi-file pick hands over nothing (`example/__tests__/picker/pickerImport.harness.ts`, `example/__tests__/picker/pickerHolds.harness.ts`).
