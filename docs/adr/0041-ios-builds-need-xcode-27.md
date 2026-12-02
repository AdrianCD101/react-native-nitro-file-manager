# iOS builds need Xcode 27

The library's iOS code needs Xcode 27 or later, with Swift 6.4 (decided 2026-12-01, before the
first release). Xcode 26.5, with Swift 6.3, cannot compile Swift that Nitrogen 0.37.2 generates for
this module: the getter of a required `Array<string>` struct field calls `.map` on the imported
`std::vector<std::string>`. Two fields have that shape, both in the test hooks'
`PickerCommittedRegistry`: `self.__registrations.map({ __item in String(__item) })` and the same for
`pendingGrantReleases`, in `nitrogen/generated/ios/swift/PickerCommittedRegistry.swift`. The struct
is a test-hook type, but ADR-0037 leaves the hook specs' generated code in the package, so every
app's build compiles it.

## Considered options

- **Reshape the spec so Nitrogen generates something else**, as ADR-0028 does when stock Nitrogen
  breaks code generation. Here the generated Swift is valid for Swift 6.4, and the reshaped spec
  would exist only for an older compiler.
- **Wait for a Nitrogen fix.** Until one shipped, no iOS build of the library would compile.

## Consequences

- `ios/XcodeRequirement.swift` fails an older compiler with a named `#error`, "needs Xcode 27 or
  later (Swift 6.4)", so the build says which toolchain it needs, whatever else the generated
  code reports.
- The README's Requirements say so.
- The iOS Harness workflow runs on the `xcode-27` runner image, and only when dispatched by hand,
  because macOS runners are the costly part of CI (`.github/workflows/harness-ios.yml`).
- An app that still builds with Xcode 26 cannot use this library on iOS.

## Proof

- The `#error` guard in `ios/XcodeRequirement.swift` fails the build on any compiler older than
  Swift 6.4 with an explicit toolchain error. It sets no order among the diagnostics, so errors
  in the generated code may be reported too, before or after it.
- The iOS Harness workflow builds the example app and runs the suites on the `xcode-27` runner
  image (`.github/workflows/harness-ios.yml`).
- Untested: an Xcode 26 build of the current code.
