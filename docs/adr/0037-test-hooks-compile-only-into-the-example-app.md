# Test hooks compile only into the example app

The five test-hook HybridObjects (`FileSystemTestHooks`, `PickerTestHooks`, `SharingTestHooks`, `GalleryTestHooks`, `NetworkTestHooks`) and `testing.ts` live in `test-hooks/` outside `package.json#files` and `exports` (ADR-0033), compiling and registering only when the example app sets `NITRO_FILE_MANAGER_TEST_HOOKS=1` (iOS) or `NitroFileManager_testHooks=true` (Android). Keeping them out of consumer builds prevents shipped apps from reaching test-only code that can arm faults, hold requests, or spoof clocks.

## Considered options

- **Delete the hooks and seams:** removes the Harness test coverage behind the library's ADRs.
- **Ship behind a runtime opt-in:** test code still ships inside consumer binaries.
- **Autolink throwing stubs in consumer builds:** ~100 stub methods that only compile in consumer builds and can drift unseen.
- **Move hooks into a separate Nitro module in `example/`:** internal library seams would have to become public native API.

## Consequences

- Hand-written Objective-C++ and JNI registration glue compiles only behind the flag (platform glue, not shared C++ or a Nitro patch, ADR-0028).
- Internal seams remain in the library (unreachable by consumers; Kotlin lacks conditional compilation across ~500 call sites).
- Nitrogen still generates hook spec types into shipped `nitrogen/generated/`, so hook specs must stay compatible with consumer compilers (ADR-0028).

## Proof

- `bun run lint:package` packs the tarball and fails if `test-hooks/`, hook specs/classes, or autolinked hooks appear (`scripts/find-shipped-test-hooks.mjs`).
- Harness suites instantiate all five hooks on iOS and Android with the flag enabled (e.g. `example/__tests__/fileSystem/publish.harness.ts`, `example/__tests__/network/backgroundDownload.harness.ts`).
- Untested: asserting `createHybridObject("PickerTestHooks")` throws in a build without the flag.
