# Bounded work is sync, everything else is a Promise

Calls whose cost does not scale with file size or directory entry count are synchronous—stat-style getters, `create()`, `info()`, `touch()`, `open()`, and `FileHandle` reads and writes—while work that scales with contents runs off the JS thread and returns a Promise, with no `*Sync` twins. Keeping unbounded work asynchronous prevents blocking the JS thread without duplicating the API surface. `rename()` is the deliberate exception, returning a Promise alongside `copy`, `move`, and `remove` (and keeping Android provider renames off the JS thread).

## Consequences

- `FileHandle` reads and writes are synchronous, so no concurrent pending call can race a handle's offset; adding async handle reads or an async stream backend would reopen this ADR.
- Streams are a JS layer over `FileHandle`, so each stream pull is a synchronous handle read.
- On Android, whole-file `bytes()` returns a direct `ByteBuffer` allocated in one contiguous block on the Java heap (avoiding a JNI allocator since the library has no shared C++), so large files should use `FileHandle` or streams.

## Proof

- Harness asserts that a handle read returns its `ArrayBuffer` directly and that sequential reads advance the offset in order (`example/__tests__/fileSystem/FileHandle.harness.ts`).
- Jest asserts that each readable-stream pull makes one `FileHandle.readBytes` call (`example/__tests__/unit/streams.test.ts`).
- Untested: the Java heap limit on Android's whole-file `bytes()`.
