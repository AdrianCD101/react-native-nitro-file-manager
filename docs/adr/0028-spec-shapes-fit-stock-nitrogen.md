# Spec shapes fit stock Nitrogen

Native `*.nitro.ts` specs adapt their names and shapes to what stock Nitrogen generates cleanly rather than carrying local Nitro or Nitrogen patches. Staying on unpatched codegen keeps upgrades straightforward and avoids maintaining custom forks of the code generator.

## Consequences

- **`basename`, not `name`:** `HybridObject.name` is reserved for the native type name.
- **`remove(options?)`, not `delete`:** Nitrogen emits method names into C++, where `delete` is a keyword (`DeleteOptions` keeps its name).
- **`parentUri: string | undefined`, not `parent: Directory`:** a base entry referencing its derived `Directory` creates a circular generated C++ header.
- **Methods, not properties, for fallible values:** `getTotalDiskSpace()`, `getAvailableDiskSpace()`, `FileHandle.getOffset()`, `seek()`, and `getSize()` are methods because generated Swift property accessors cannot throw (`isOpen` and `mode` stay properties).
- **`entry.watch()`, not a factory method:** entry classes must not import the root (breaks Jest), and a watcher struct referencing entry objects would create the same circular header as `parent`.
- **Shared indexed `DirectoryListing` for `Directory.list()`:** children stay public `File | Directory` objects backed by one native listing, because each Android Nitro bridge object holds 3 JNI global references and ~16,860 individual entries overflow ART's 51,200-reference table.
- **Prefixed colliding spec types:** Nitrogen 0.37 includes generated C++ headers by bare filename, so new spec types that collide with other Nitro libraries (such as `NitroFileManagerMediaKind`, re-exported as `MediaKind`, vs VisionCamera's `MediaType.hpp`) are prefixed until Nitro qualifies includes.
- **No required `Array<string>` struct fields:** stock Nitrogen 0.37 generates `.map` over `std::vector<std::string>`, which fails to compile on Xcode 26 (Swift 6.3); return string arrays from methods or make the field optional instead (verified on Xcode 26.5 in `.github/workflows/ios-build.yml`).

## Proof

- Harness asserts that `list()` returns `File` and `Directory` instances (`example/__tests__/fileSystem/Directory.harness.ts`).
- Jest asserts that a listed child delegates to its native listing by index (`example/__tests__/unit/wrappers.test.ts`).
- Untested: large-directory listings exercising Android ART's JNI global-reference limit (~16,860+ entries).
