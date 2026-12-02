# Bounded work is sync, everything else is a Promise

Calls whose cost does not grow with a file's size or a directory's entry count are synchronous: stat-style getters, `create()`, `info()`, `touch()`, `open()` and every `FileHandle` byte operation. Anything that grows with contents returns a Promise and runs off the JS thread. There are no `*Sync` twins of async calls. `rename()` is the exception: its cost does not grow, but it returns a Promise. The reason was not recorded. This was decided before ADRs; no reason beyond keeping unbounded work off the JS thread was recorded.

## Consequences

- Handle reads and writes are sync, so no pending call can move a handle's offset (the race in expo/expo#47945 cannot happen). Async handle reads, or an async stream backend, reopen this ADR.
- Streams are a JS layer over `FileHandle`, so each stream pull is a sync handle read.
- On Android, whole-file `bytes()` returns a direct `ByteBuffer`, counted against the Java heap and served from one contiguous block (found 2026-09-09). It suits files that fit in the app's heap; larger files go through handles or streams. Avoiding this would need a JNI allocator, and the library has no shared C++.

## Proof

- Harness asserts that a handle read returns its `ArrayBuffer` directly and that sequential reads move the offset in order (`example/__tests__/fileSystem/FileHandle.harness.ts`).
- Jest asserts that each readable-stream pull is one `FileHandle.readBytes` call (`example/__tests__/unit/streams.test.ts`).
- Untested: the Java heap limit on Android's whole-file `bytes()`.
