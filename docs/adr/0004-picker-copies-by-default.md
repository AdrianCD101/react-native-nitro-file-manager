# Picker copies files by default on both platforms

The default `mode: 'copy'` imports the picked file into app-owned cache on iOS and Android. `mode: 'open'` returns the original. Directories always open in place. We keep copy as the default because an import is a plain `file://` the app owns, while an original needs security scope on iOS and stays a `content://` document behind its provider on Android.

## Proof

- Harness asserts that a default pick lands in the library's published import folder on both platforms (`example/__tests__/picker/picker.ios.harness.ts`, `example/__tests__/picker/picker.android.harness.ts`), that a write through a `mode: 'open'` pick shows in the original, and that a picked folder stays outside the imports (`example/__tests__/picker/pickerOpenMode.harness.ts`).
