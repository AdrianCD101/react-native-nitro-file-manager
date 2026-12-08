# iOS builds on Xcode 26

The library's iOS code builds with Xcode 26 (Swift 6.3) as well as Xcode 27 (decided 2026-12-07,
after 1.0.1). For a required `Array<string>` struct field, Nitrogen 0.37.2 generates a getter that
calls `.map` on the imported C++ field, a `std::vector<std::string>`, and Swift 6.3 cannot compile
it. The only struct with that shape was the test hooks' `PickerCommittedRegistry`, whose generated
code ships and compiles in every app (ADR-0037). So the struct is gone: `PickerTestHooks` returns
its two lists from `readCommittedRegistrations()` and `readPendingGrantReleases()`. A Swift
method that returns `Promise<Array<string>>` builds its vector with `push_back` and reads no C++
field.

## Considered options

- **Require Xcode 27.** We did this from 2026-12-01: a `#error` guard failed any compiler older than
  Swift 6.4. We dropped it because it locked every app still on Xcode 26 out of the library on iOS,
  for a test-hook type that no app can use. We had rejected the reshape because it existed only for
  an older compiler. That cost is two hook methods.
- **Make the two fields optional.** Nitrogen then unwraps into a local before mapping, as it does for
  `PickFileRequest.types`, which the Xcode 26 failure did not name. But the fields are never absent.
- **Move the hook specs out of the package's code generation.** Nitrogen writes one Swift bridge,
  umbrella header and autolinking set per module. The hook classes must stay in the library's module
  to reach its internal seams, so a second generation run would overwrite the first.

## Consequences

- Each read sees one whole committed generation, but the two are separate calls. The kill-window
  suite reads them while nothing commits.
- A required `Array<string>` field on any struct, public or hook, breaks Xcode 26 builds again.

## Proof

- `example/__tests__/picker/pickerKillWindow.android.harness.ts` reads both lists on Android.
- Untested: nothing has yet built the library with Xcode 26. The iOS build workflow will, on
  Xcode 26.5, for each push to `main` and pull request that touches iOS inputs
  (`.github/workflows/ios-build.yml`).
