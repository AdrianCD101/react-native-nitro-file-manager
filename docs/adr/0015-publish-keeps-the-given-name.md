# Publish keeps the given name over the MIME type

`FileSystem.publish()` preserves the caller-provided filename on both platforms, even when its extension omits or differs from the source's MIME type. On Android, MediaStore normally appends an extension matching the row's MIME type (turning `Invoice` or `Invoice.pdf` from a `.txt` source into `Invoice.txt` or `Invoice.pdf.txt`), whereas iOS keeps names verbatim. To keep names identical across platforms, Android sends the source's MIME type only when the filename's extension agrees with it, and `application/octet-stream` otherwise so MediaStore leaves the name alone.

## Considered options

- **Append the source's extension on both platforms:** keeps names aligned with content, but the app does not get the name it asked for.
- **Reject names whose extension disagrees with the source:** predictable, but breaks extensionless names like `Invoice`.
- **Accept the platform difference:** the same call would produce different filenames on iOS and Android.

## Consequences

- The returned `File.type` follows the filename's extension on both platforms rather than the source's content (Android scans the extension when MediaStore reveals the pending row), so `Invoice.pdf` published from a `.txt` source reports `application/pdf`.
- A filename with no known extension has no `type` on iOS and `application/octet-stream` on Android.
- `name` is capped at 231 UTF-8 bytes and `folder` at 255 on both platforms, rejecting longer values with `invalidPath` before writing—because MediaStore prepends a 20-byte `.pending-<expiry>-` prefix (plus ` (1)` during concurrent same-name publishes) and truncates or fails past 255 bytes.

## Proof

- Harness asserts that `Invoice`, `Invoice.pdf`, and `Invoice.zzz` from a `.txt` source keep their names, that `Invoice.pdf` reports `application/pdf` on both platforms while `Invoice` and `Invoice.zzz` report no `type` on iOS and `application/octet-stream` on Android, and that names over 231 bytes or folders over 255 bytes reject (`example/__tests__/fileSystem/publish.harness.ts`). On Android it also asserts that a matching extension with different casing preserves the source's type (`example/__tests__/fileSystem/publish.android.harness.ts`).
- Untested: MediaStore rewriting a mismatched extension or truncating/failing a pending name past 255 bytes (no saved test bypasses the guard to reach MediaStore).
