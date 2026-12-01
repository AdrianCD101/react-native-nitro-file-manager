# A test for one platform lives in a platform file

A Harness test that runs on only one platform lives in `<subject>.ios.harness.ts` or `<subject>.android.harness.ts`. react-native-harness runs such a file only on the matching runner. A test that checks the same behaviour on both platforms stays in the shared file and keeps small per-platform differences as a branch inside the test.

This drops an earlier goal that both runners register the same number of tests. The goal only ever held inside shared files, because each runner leaves the other platform's files out of its run (Harness passes Jest a `--testPathIgnorePatterns`). It also pushed one-platform tests into shared files behind `if (Platform.OS …) return`, where a test reports a pass on the other platform without running anything.

## Consequences

- Android API-level gates (`Platform.Version >= 29`) and device checks stay inside the test, because a file name cannot express them.
- A platform file does not check its own platform again.
- A test whose body is mostly one branch per platform becomes two tests, one in each platform file.

## Proof

- Lint: the oxlint rule `local/harness-platform-files`, set to `error` in `oxlint.config.ts`, reports four problems: `platformFile`, `earlyReturn`, `oneSidedRegistration` and `testFunctionByPlatform`.
