# Argent tests prove one OS fact, and run on demand

An Argent e2e test proves one fact that only the real OS can supply, and reads it from one verdict line on its driver screen (decided 2026-11-25). The fact is either that a real picker, share sheet, open-with menu or permission prompt opens from the library's call and hands back something the library can use, or that the library recovers after the OS ends the process or recreates the Activity. Everything else the library decides, such as settlement counts, staging, the presentation gate, hashes and cleanup, is proved by Harness through the `*TestHooks` seams.

The saved tests are a small set, about one per OS fact per platform. They run when a new iOS or Android version ships and when a change touches a system screen; they are not proof for every behaviour change. Checking a new feature against the real OS is a one-off `argent-test-ui-flow` run through its QA driver, with no saved test.

We chose this because the tests failed more often on the simulator, the OS version or a screen layout than on a library change: each one walked deep through system and other apps' screens and checked dozens of library rows on the way. Once, a stale Files index on an iOS 27.2 simulator stalled two tests, while the tests that drove little system UI passed on the same simulator. And each bug they found came the first time a feature met the real OS, such as the iOS share that reported success while no app received anything (AS-1); after the fix, a Harness test held it (`example/__tests__/sharing/shareCopies.ios.harness.ts`).

## Limits

- No other app's screens, such as Preview, Photos, Markup, HTML Viewer or the home screen. The handoff result is the library's whole promise (ADR-0011), so what the recipient shows is not checked.
- No pixel baselines or device rotation, and no tap coordinates in the app's own screens. A system screen the test runner cannot see, such as the Files picker or the share sheet on iOS, leaves no selector to tap, so a coordinate tap is allowed there. It is taken from `describe` on the device the test runs on, named by an echo, and followed by the hard check on the verdict line. It ties the test to that device size.
- No browsing folders in Files or DocumentsUI where the driver can pin the folder with `initialDirectory`. A test browses only where that pin cannot work: another app's container on iOS, and on Android any folder the user has not picked before, which DocumentsUI ignores as a starting point.

## Considered options

- **Keep the old rule: a saved test per QA driver**, flagged only when every assertion was library behaviour. One OS fact could then carry many library rows, which is how single tests grew past 400 lines. Their steps inside system screens also cannot use selectors fixed by app code, which `argent-create-e2e` requires of a stable test.
- **No saved tests, only one-off checks.** OS updates are when these facts break, as the iOS 26 presentation race noted in `SharingSession` shows, and a saved set makes that check the same every time.
- **Drop Argent and rely on Harness alone.** The test hooks fake the picker's selection, its dismissal and the move to the background. Without Argent, nothing would check that the real OS behaves the way those fakes assume.

## Consequences

- A test that only repeats Harness results, checks another app's screen, or repeats an OS fact the saved set already covers is deleted. Before it is deleted, each library check whose only proof was that test gets a Harness test.
- A test with several legs keeps one. A dismissal test dismisses once, not three times.
- QA driver screens stay after their test is deleted, because one-off checks run through them.
- Rotation with a share sheet or popover up has no test. The library code it covered is one line, the iPad popover anchor in `SharingSession`, and on Android, Activity recreation keeps its own test with the picker up, not with the share sheet up.
- Some facts look like library logic but come from the OS, such as the order in which iOS calls the open-in menu's delegate. Those stay in Argent; recording them is the driver's job.
