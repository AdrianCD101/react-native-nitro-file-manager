# One-test platform subjects share a module platform file

When this was decided, Harness cold-started the app for every test file, so a platform file that held one test cost a whole launch. The runner now resets only the JS runtime between files (`resetEnvironmentBetweenTestFiles: "runtime"` in `example/rn-harness.config.mjs`) and keeps the native process, so a file costs a runtime reload instead; the public history does not record when that changed. The rule stays. A one-platform subject with a single test now lives as its own `describe` in the module's platform file, such as `picker.ios.harness.ts` or `sharing.android.harness.ts`, not in `<subject>.ios.harness.ts`. This narrows the file naming in ADR 0016; its rule that one-platform tests live in platform files, never behind a `Platform.OS` guard in a shared file, still holds. A subject moves back to its own platform file once it has more than one test.

## Considered options

- **Reset only the JS runtime between files** (`resetEnvironmentBetweenTestFiles: "runtime"`). Rejected at first: native holds, the presentation gate and the counters would then survive from file to file, so every suite would need its own native reset. The runner uses it now, and that cost is paid: each suite resets the test hooks it asserts on.

## Consequences

- Every test file shares the app's native process with the files run before it, and subjects in one module platform file also share a JS runtime. Each keeps its own setup and resets the test hooks it asserts on.
- A shared file with a single test and no platform counterpart joins the shared file of a related subject.
