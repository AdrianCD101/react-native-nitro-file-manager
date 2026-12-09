# The file-type filter is strict

When `types` is given, a picked file must have a known, specific MIME type matching the filter; an unknown, generic, or mismatching type—or a filter the platform cannot represent—rejects with `invalidArgument`. The type comes strictly from source, provider, or OS metadata rather than sniffing file bytes, and the filter is applied as given without widening. Strict matching ensures callers who pass `types` only receive verified matches instead of arbitrary files with missing or generic types.

## Proof

- Harness asserts that a pick with an absent, generic, or mismatching type rejects `invalidArgument` under `types`, and that bytes are never sniffed (PNG bytes without PNG metadata or under `.txt` fail an image filter; text bytes with PNG metadata pass) (`example/__tests__/picker/pickerMimeFilter.harness.ts`). On iOS, an unrepresentable filter also rejects `invalidArgument` (`example/__tests__/picker/picker.ios.harness.ts`).
- On iOS, any MIME spelling Apple maps to one specific type matches (for example `text/xml` and `application/xml`), so passing both platforms' spellings imports an `.xml` file on both (`example/__tests__/picker/pickerMimeFilter.harness.ts`).
- Android validates MIME strings and passes them straight to the intent type or `EXTRA_MIME_TYPES`, with no MIME-to-platform-type conversion step that can fail like iOS (`android/src/main/java/com/margelo/nitro/nitrofilemanager/PickerMimeType.kt`, `android/src/main/java/com/margelo/nitro/nitrofilemanager/PickerIntents.kt`).
- Untested (and not guaranteed): avoiding opening a rejected source. On iOS, the type check runs inside the coordinated read (which can trigger a cloud download) (`ios/PickedDocument.swift`); on Android, no seam counts source opens.
