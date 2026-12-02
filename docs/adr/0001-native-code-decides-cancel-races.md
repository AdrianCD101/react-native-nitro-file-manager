# Native code decides cancel races

Every request that takes an `AbortSignal` has a hidden native operation with one method, `cancel()`. That operation alone decides the final result, and decides it once. JS only connects the AbortSignal to it and never races the native Promise. A signal already aborted rejects before native work starts, except on an attach, whose work may already have finished. We chose this because a JS race could report "cancelled" for work that native code had already finished, such as a published import or a shown share sheet. If native work finishes before the abort arrives, the native result wins.

## Proof

- Harness asserts that a Picker abort held after commit resolves with the import. A scripted selection held at its dismissal stands in for a chooser still on screen, and an abort there rejects `cancelled` promptly and settles once (`example/__tests__/picker/pickerHolds.harness.ts`). On iOS a scripted chooser disappears and delivers its selection a second later; an abort after the gate is free leaves the request `cancelled`, settled once, with nothing imported when the late selection arrives (`example/__tests__/picker/pickerLateResult.ios.harness.ts`).
- Harness holds Sharing after the native outcome is known and aborts before the JS promise settles. Android still resolves `handed-off` for the scripted receiver; iOS still rejects with the injected activity error (`example/__tests__/sharing/shareReceiver.android.harness.ts`, `example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Harness asserts that a signal already aborted starts no native picker request (`example/__tests__/picker/pickerCounters.harness.ts`), and that an attach with one still resolves a finished outcome (`example/__tests__/network/backgroundDownload.harness.ts`, `example/__tests__/network/backgroundUpload.harness.ts`).
- Untested: an abort while a real chooser is on screen. Every saved case scripts the chooser.
