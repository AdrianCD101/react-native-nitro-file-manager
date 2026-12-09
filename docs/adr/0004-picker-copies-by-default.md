# Picker copies files by default on both platforms

The default `mode: 'copy'` on file picks imports into app-owned cache on both platforms, while `mode: 'open'` returns the original and directories always open in place. Copy mode is the default because an import is a plain `file://` sandbox entry the app owns, whereas an original requires an iOS grant or remains a `content://` document behind an Android provider.

## Proof

- Harness asserts that a default pick lands in the library's import folder on both platforms (`example/__tests__/picker/picker.ios.harness.ts`, `example/__tests__/picker/picker.android.harness.ts`), that a write through a `mode: 'open'` pick mutates the original, and that a picked directory stays outside the import folder (`example/__tests__/picker/pickerOpenMode.harness.ts`).
