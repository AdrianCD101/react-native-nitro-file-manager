# Native code decides cancel races

Every Picker and Sharing request has a hidden native operation with one method, `cancel()`. That operation alone decides the final result, and decides it once. JS only connects the AbortSignal to it and never races the native Promise. We chose this because a JS race could report "cancelled" for work that native code had already finished, such as a published import or a shown share sheet. If native work finishes before the abort arrives, the native result wins.

## Proof

- Harness asserts that a Picker abort held after commit resolves with the import, and that an abort while the chooser is up rejects `cancelled` and settles once (`example/__tests__/picker/pickerHolds.harness.ts`, `example/__tests__/picker/pickerLateResult.ios.harness.ts`).
- Harness holds Sharing after the native outcome is known and aborts before the JS promise settles. Android still resolves `handed-off` for the scripted receiver; iOS still rejects with the injected activity error (`example/__tests__/sharing/shareReceiver.android.harness.ts`, `example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
