# The file-type filter is strict

When `types` is given, a picked file must have a known, specific MIME type that matches it. An unknown or generic type fails with `invalidArgument`, and so does a filter the platform cannot apply. The type comes from source, provider or OS metadata, never from reading the file content, and the filter is never quietly widened. We chose strict because a caller that passes `types` relies on getting only those types, and a file whose type is unknown or generic could be anything.

## Proof

- Harness asserts that a pick whose type is absent, generic or mismatching rejects `invalidArgument` under `types` (`example/__tests__/picker/pickerMimeFilter.harness.ts`), and on iOS that a filter the platform cannot represent rejects `invalidArgument` (`example/__tests__/picker/picker.ios.harness.ts`).
- On iOS a filter is any MIME spelling Apple maps to one specific type, so `text/xml` stands for XML as `application/xml` does; a picked file matches when it has that type. One list with both platforms' spellings imports an `.xml` file on both (`example/__tests__/picker/pickerMimeFilter.harness.ts`, the XML cases).
- Android validates the MIME filters and passes accepted strings directly as the intent type or `EXTRA_MIME_TYPES`. It has no MIME-to-platform-type conversion step that can fail like the iOS case (`PickerMimeType.kt`, `PickerIntents.kt`).
- The same suite asserts on both platforms that the type never comes from the bytes: PNG bytes without PNG metadata, or under a `.txt` name, reject an image filter, and text bytes with PNG metadata pass it (`example/__tests__/picker/pickerMimeFilter.harness.ts`, the M5 cases).
- Not claimed, and untested: that a rejected pick never opens its source. On iOS it does: the pick checks the type inside its coordinated read of the source, which can download a cloud file, after it has checked the entry (`ios/PickedDocument.swift`). On Android no seam counts the opens of a picked source.
