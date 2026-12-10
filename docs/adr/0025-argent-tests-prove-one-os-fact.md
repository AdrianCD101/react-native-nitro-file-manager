# Argent tests prove one OS fact, and run on demand

Each saved Argent e2e test proves one fact only the real OS can supply—opening a real chooser, share sheet, open-with menu, or permission prompt, or recovering from process death or Activity recreation—verified through a single verdict line on its QA driver screen. Library logic (settlement, staging, the presentation gate, hashes, cleanup) belongs in Harness via `*TestHooks`, leaving a small saved Argent set (~one test per OS fact per platform) run on demand for OS upgrades or system-screen changes; new features use one-off `argent-test-ui-flow` checks through their QA driver. Deep multi-step UI tests break far more often on simulator state and OS layout changes than on library bugs, while real-OS regressions surface at the boundary where the library first meets the system UI.

## Considered options

- **One saved Argent test per QA driver:** mixes many library assertions with system UI steps that lack stable app selectors, making tests long and brittle.
- **One-off checks only, no saved Argent set:** leaves no repeatable check when a new iOS or Android release changes system-screen behaviour.
- **Harness alone:** `*TestHooks` fakes picks, dismissals, and backgrounding, so nothing would verify that the real OS matches those assumptions.

## Consequences

- **Test boundaries:** stay inside the app and system screen (never assert recipient apps' UI—handoff is the library's contract, ADR-0011), pin folders with `initialDirectory` unless browsing is required (another app's iOS container or an unpicked Android folder), and use selectors inside the app—allowing a `describe`-derived coordinate tap (named in an `echo`, checked by the verdict line, tied to that device size) only inside opaque system screens where no selector exists.
- **Minimal scope:** each saved test exercises one leg (e.g. one dismissal, not three), omits pixel baselines and rotation (iPad popover anchor rotation is untested; Android Activity recreation is tested with the picker, not the share sheet), and keeps QA driver screens for one-off checks.
- **Permission states:** Harness runs with the app's runtime permissions granted (`permissions: true` in `example/rn-harness.config.mjs`); a check that needs one denied is an OS fact, so it is an Argent test that sets the permission with `settings-permissions` before launch.
- **OS-owned ordering stays in Argent:** behaviour that looks like library logic but originates in the OS—such as the iOS open-with menu's delegate callback order—remains in Argent and is reported on the driver screen.

## Proof

- Saved OS-fact suites live in `.argent/e2e/` (one file per OS fact per platform).
