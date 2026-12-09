# A test for one platform lives in a platform file

A Harness test that runs on only one platform lives in `<subject>.ios.harness.ts` or `<subject>.android.harness.ts`, while cross-platform tests stay in shared files with small platform branches inline. Putting one-platform tests in shared files behind `if (Platform.OS …) return` reports a false pass on the other platform without executing anything. Keeping platform files separate makes each runner's results honest, since `react-native-harness` already ignores the opposite platform's files.

## Consequences

- Android API-level gates (`Platform.Version >= 29`) and device checks stay inside the test, because a filename cannot express them.
- A platform file never checks its own platform again.
- A test whose body is mostly one branch per platform splits into two platform files.

## Proof

- Lint: `local/harness-platform-files` (`oxlint.config.ts`, `error`) enforces `platformFile`, `earlyReturn`, `oneSidedRegistration`, and `testFunctionByPlatform`.
