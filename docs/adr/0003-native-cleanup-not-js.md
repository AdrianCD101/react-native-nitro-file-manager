# Native code frees native objects, not JS

Automatic cleanup of native objects relies on native reachability (ARC on iOS, JVM GC on Android) rather than a JS `FinalizationRegistry`; Kotlin Nitro `dispose()` is only called explicitly. Release is eventual, with `close()` on a `FileHandle` as the only deterministic release. Native holders can outlive their JS wrappers (for example across a React reload without process death), so native code must decide when resources and access leases are released.

## Proof

- Harness asserts that `close()` leaves `isOpen` false and every read or write on a closed handle throws `handleClosed` (`example/__tests__/fileSystem/FileHandle.harness.ts`).
- Harness parks a native read holding an access lease, disposes the entry, and forgets the saved access; the read still returns the file's contents and the last native holder releases the grant once (`example/__tests__/picker/pickerFinalRelease.harness.ts`).
- Untested: cleanup after garbage collection and across a React reload (saved tests close handles and release holds explicitly).
