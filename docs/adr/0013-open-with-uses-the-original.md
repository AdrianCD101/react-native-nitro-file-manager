# Open with uses the original file

`Sharing.openWith()` hands the original file directly to the receiving app without making a share copy (unlike `share()` in ADR-0009). Opening a file in another app avoids duplicating potentially large files into the share cache when the caller already has the file in place.

## Consequences

- The caller must keep the file in place for as long as the receiving app may need it, even after `openWith()` resolves; the library's own access lease does not prevent the file from being deleted, modified, or revoked.
- On Android, `file://` sources must lie within the `FileProvider` roots (ADR-0039), whereas `share()` copies first and accepts any readable file.

## Proof

- Jest asserts that the JS wrapper forwards the original file to the native layer (`example/__tests__/unit/wrappers.test.ts`).
- On iOS, Harness refuses the open-with menu via a test seam and asserts the menu received the original's name, no batch was made in the share cache, the share cache stayed unchanged, and the original's URI and bytes remained intact (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Untested: verifying original-file handoff and untouched share cache on Android in a saved test (Harness cannot dismiss a real open-with menu there and no seam refuses an open).
