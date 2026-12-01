# One-test platform subjects share a module platform file

Harness cold-starts the app for every test file, so a platform file that holds one test costs a whole launch. A one-platform subject with a single test now lives as its own `describe` in the module's platform file, such as `picker.ios.harness.ts` or `sharing.android.harness.ts`, not in `<subject>.ios.harness.ts`. This narrows the file naming in ADR 0016; its rule that one-platform tests live in platform files, never behind a `Platform.OS` guard in a shared file, still holds. A subject moves back to its own platform file once it has more than one test.

## Considered options

- **Reset only the JS runtime between files** (`resetEnvironmentBetweenTestFiles: "runtime"`). Native holds, the presentation gate and the counters would then survive from file to file, so every suite would need its own native reset.

## Consequences

- Subjects in one module platform file share an app process. Each keeps its own setup and resets the test hooks it asserts on.
- A shared file with a single test and no platform counterpart joins the shared file of a related subject.
