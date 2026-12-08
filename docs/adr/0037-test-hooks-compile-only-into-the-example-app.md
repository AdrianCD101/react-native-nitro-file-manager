# Test hooks compile only into the example app

The five test-hook objects (`FileSystemTestHooks`, `PickerTestHooks`, `SharingTestHooks`,
`GalleryTestHooks`, `NetworkTestHooks`) and the JS module that drives them (`testing.ts`, formerly
`src/testing.ts`) serve this repo's Harness suites and QA drivers only. They are not autolinked and
not in the npm package (decided 2026-12-01, before the first release). Their native classes, the
file that registers them, their specs and the JS module live outside `package.json#files`, in
`test-hooks/`, and compile only behind a build flag that only the example app sets: on iOS the
environment variable `NITRO_FILE_MANAGER_TEST_HOOKS=1`, which the podspec reads, and on Android the
Gradle property `NitroFileManager_testHooks=true`, which adds a source directory and a CMake define.
A consumer's app never registers the names, so `createHybridObject('PickerTestHooks')` throws.

Until this decision every consumer app compiled and registered them, so any JS in that app could
arm a fault, hold an operation or change a clock.

## Considered options

- **Delete the hooks and seams.** The Harness suites that the ADRs cite as proof would go with them.
- **Ship them, but refuse to arm unless the host app opts in.** The test code would still ship.
- **Keep them autolinked as throwing stubs, with the real classes behind the flag.** That is about
  100 methods to stub, and the stubs compile only in a consumer's build, so they can drift unseen.
- **A separate Nitro module in `example/`.** The seams are `internal` on both platforms, so they
  would have to become public native API.

## Consequences

- Nitro registers objects only from C++, so registration is a short hand-written Objective-C++
  file on iOS and JNI C++ file on Android, compiled only behind the flag. This is platform glue, not
  shared C++, and not a Nitro patch (ADR-0028).
- The seams stay in the library. Nothing a consumer can reach arms or reads them, though a few
  counters still tick on picks and shares. Compiling every seam call out would touch about 500 call
  sites, and Kotlin has no conditional compilation.
- Nitrogen still generates the hook specs into `nitrogen/generated/`, which ships, so a consumer's
  build compiles their abstract spec types with nothing registered for them. A hook spec shape that
  a consumer's compiler rejects therefore breaks every app's build (ADR-0044).
- The example app's Babel alias and tsconfig path for `src/testing` follow the module to its new
  home. ADR-0033's rule that the hooks stay out of the `exports` map still holds.

## Proof

- `bun run lint:package` packs the package and fails when the tarball holds anything under
  `test-hooks/`, a hook class, a hook spec, the testing module or a registration file, or when its
  `nitro.json` autolinks a hook (`scripts/find-shipped-test-hooks.mjs`).
- With the flag on, the Harness suites that drive the hooks create all five through the
  hand-written registration on iOS and Android (`example/__tests__/`, for example
  `fileSystem/publish.harness.ts` and `network/backgroundDownload.harness.ts`).
- Untested: nothing asserts that `createHybridObject('PickerTestHooks')` throws in an app built
  without the flag.
