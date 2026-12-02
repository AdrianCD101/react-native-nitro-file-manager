# Share copies are kept for about 24 hours

Share copies become eligible for deletion 24 hours after the sheet shows, and are swept on a later share. There is no public cache API. This is a cleanup policy, not a promise: idle copies can stay longer, and the OS can remove them sooner. We chose a time limit because the library cannot know when the receiving app has finished reading, and keeping copies forever would grow the cache without limit.

## Proof

- Harness asserts, with an injected clock, that a sweep gives an armed orphan a 24-hour expiry, removes a batch after its expiry and keeps a younger one (`example/__tests__/sharing/shareRecovery.harness.ts`).
- Harness asserts that a newly presented share gets an expiry 24 hours after its presentation, on iOS (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`) and on Android (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Harness asserts that a share runs the sweep before it copies: an injected sweep failure rejects the share with no share copy made (`example/__tests__/sharing/shareFaults.harness.ts`).
