# Spec shapes fit stock Nitrogen

Specs use shapes that stock Nitrogen generates cleanly, and the repo carries no Nitro or Nitrogen patch. Where the natural name or shape broke code generation (Nitro 0.37.1), the spec changed instead:

- **`basename`, not `name`:** `HybridObject.name` is reserved for the native type name.
- **`remove(options?)`, not `delete`:** Nitrogen emits method names into C++, where `delete` is a keyword. The options type stays `DeleteOptions`.
- **`parentUri: string | undefined`, not `parent: Directory`:** a base entry that references its derived `Directory` makes a circular generated C++ header.
- **Methods, not properties, for values that can fail:** `getTotalDiskSpace()`, `getAvailableDiskSpace()`, and `FileHandle.getOffset()`, `seek()` and `getSize()`. Swift's generated property accessors cannot throw, and a method keeps the failure catchable instead of returning a made-up value. `isOpen` and `mode` stay properties.
- **`entry.watch()`, not a factory method:** the JS classes must not import the root (it breaks Jest), and a watcher struct holding entry objects would make the same circular header as `parent`.
- **`Directory.list()` children share one indexed native listing** instead of one bridge object each, while the public result stays a `File | Directory` array (user-approved 2026-10-02). On Android each bridge object holds 3 JNI global references, so a listing of about 16,860 entries overflowed ART's 51,200-reference table and aborted the app.

## Proof

- Harness asserts that `list()` returns `File` and `Directory` instances (`example/__tests__/fileSystem/Directory.harness.ts`).
- Jest asserts that a listed child's calls reach its listing by index (`example/__tests__/unit/wrappers.test.ts`).
- Untested: the shared native listing. The suite that exercised it at 20,000 entries was removed on 2026-11-27.
