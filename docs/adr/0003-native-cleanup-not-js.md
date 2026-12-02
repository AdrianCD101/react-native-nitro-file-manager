# Native code frees native objects, not JS

Kotlin Nitro `dispose()` is only called by hand. Natural cleanup uses native reachability (ARC on iOS, the JVM collector on Android), never a JS `FinalizationRegistry`. Cleanup is eventual, not tied to a JS scope; closing a handle is the only exact release. Native holders can outlive their JS objects, for example across a React reload, which is not process death, so JS cannot be the one that decides when access is released.

## Proof

- Harness asserts that `close()` leaves `isOpen` false and that every byte operation on a closed handle throws `handleClosed` (`example/__tests__/fileSystem/FileHandle.harness.ts`).
- Harness parks a native read after it acquires scoped access, then disposes the entry and forgets the saved grant. The read still returns the file's contents; its last native holder releases the grant exactly once (`example/__tests__/picker/pickerFinalRelease.harness.ts`).
- On the iOS simulator and Android emulator, a one-off probe observed a fixture's open file descriptor (`lsof` on iOS, `/proc/<pid>/fd` on Android). Dropping the last JS handle reference without calling `close()` removed the descriptor after Hermes collection and, on Android, forced JVM collection. The app process stayed alive.
- A one-off React reload on both platforms replaced the JS runtime without changing the PID. The new runtime found the same parked native read still holding its grant after the entry had been disposed and the saved grant forgotten. Releasing the hold released the last grant exactly once.
- Untested: cleanup after garbage collection and after a JS reload, in a saved test. The saved tests close handles and release holds explicitly; the descriptor and reload observations above are one-off.
