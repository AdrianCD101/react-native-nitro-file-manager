# Publish keeps the given name over the MIME type

On Android, MediaStore makes a display name's extension match the row's MIME type. So `Invoice` published from a `.txt` source would become `Invoice.txt`, and `Invoice.pdf` would become `Invoice.pdf.txt`. iOS keeps the name as given. We decided that the name the app passes is the name the user sees, on both platforms. Android sends the source's MIME type only when the name's extension agrees with it, and `application/octet-stream` otherwise, which MediaStore leaves alone.

## Considered options

- **Add the extension on both platforms.** iOS would also append the source's extension. Names would always match the content, but the app would not get the name it asked for.
- **Reject a name whose extension does not fit the source.** This is predictable, but `Invoice` with no extension would fail.
- **Accept the difference.** The returned `File` reports the real name, but the same call would give different names on each platform.

## Consequences

- The returned `File`'s `type` follows the name's extension on both platforms, not the source's content. Android sends `application/octet-stream` while the copy is pending, and MediaStore's scan at the reveal sets the type from the extension. So `Invoice.pdf` published from a text source reports `application/pdf`, and the file browser may offer an app that cannot open it.
- A name with no known extension has no `type` on iOS and `application/octet-stream` on Android.
- `name` is capped at 231 UTF-8 bytes on both platforms, and `folder` at 255. MediaStore writes a pending copy under a 20-byte `.pending-<expiry>-` prefix, plus ` (1)` while a same-name publish is pending, and shortens or fails a longer name, so Publish rejects it `invalidPath` before writing.

## Proof

- Harness asserts that `Invoice`, `Invoice.pdf` and `Invoice.zzz` from a text source keep their names, that `Invoice.pdf` reports `application/pdf` on both platforms while `Invoice` and `Invoice.zzz` report no type on iOS and `application/octet-stream` on Android, and that a name over 231 bytes or a folder over 255 is rejected (`example/__tests__/fileSystem/publish.harness.ts`). On Android it asserts that a name whose extension matches the source's type in another case keeps the source's type (`example/__tests__/fileSystem/publish.android.harness.ts`).
- Untested: that MediaStore changes a name's extension to the row's type, and shortens or fails a pending name over 255 bytes. No saved test lets a mismatched type or a longer name reach MediaStore.
