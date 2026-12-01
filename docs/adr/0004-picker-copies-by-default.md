# Picker copies files by default on both platforms

The default `mode: 'copy'` imports the picked file into app-owned cache on iOS and Android. `mode: 'open'` returns the original. Directories always open in place. This replaces an earlier decision where Android ignored `mode` and always opened in place. The reason was not recorded (picker interview, 2026-09-10).

## Proof

- Harness asserts that a default pick lands in the library's published import folder on both platforms (`example/__tests__/picker/picker.ios.harness.ts`, `example/__tests__/picker/picker.android.harness.ts`), that a write through a `mode: 'open'` pick shows in the original, and that a picked folder stays outside the imports (`example/__tests__/picker/pickerOpenMode.harness.ts`).
