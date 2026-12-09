# Native code decides cancel races

Every request taking an `AbortSignal` pairs with a hidden native `cancel()` handle, and native code alone decides the outcome once (with a narrow exception for a completed rename in ADR-0022). JS forwards `AbortSignal` to `cancel()` and waits for the native Promise; an already-aborted signal rejects before native work starts, except on an attach whose work may already have finished. Racing in JS could report `cancelled` after native work already completed (such as a finished import or a shown share sheet), so if native work finishes before the cancel arrives, the native result wins.

## Proof

- Harness asserts that cancelling a Picker request held after commit still resolves with the import, and cancelling a scripted pick held at dismissal rejects `cancelled` promptly and settles once (`example/__tests__/picker/pickerHolds.harness.ts`). On iOS, when a scripted chooser dismisses and delivers its pick a second later, cancelling after the gate frees leaves the request `cancelled` and settled once, importing nothing (`example/__tests__/picker/pickerLateResult.ios.harness.ts`).
- Harness holds Sharing after the native outcome is known and cancels before the JS Promise settles: Android still resolves `handed-off` (`example/__tests__/sharing/shareReceiver.android.harness.ts`) and iOS still rejects with the injected activity error (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Harness asserts that an already-aborted signal starts no native Picker request (`example/__tests__/picker/pickerCounters.harness.ts`), while an attach with one still resolves a finished outcome (`example/__tests__/network/backgroundDownload.harness.ts`, `example/__tests__/network/backgroundUpload.harness.ts`).
- Untested: cancelling while a real chooser is on screen (every saved case scripts the chooser).
