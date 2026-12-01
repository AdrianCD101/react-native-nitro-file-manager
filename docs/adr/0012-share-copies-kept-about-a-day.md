# Share copies are kept for about 24 hours

Share copies become eligible for deletion 24 hours after the sheet shows, and are swept on a later share. There is no public cache API. This is a cleanup policy, not a promise: idle copies can stay longer, and the OS can remove them sooner. We chose a time limit because the library cannot know when the receiving app has finished reading, and keeping copies forever would grow the cache without limit.

## Proof

- Harness asserts, with an injected clock, a 24-hour expiry, removal by a sweep after it, and survival of a younger batch (`example/__tests__/sharing/shareRecovery.harness.ts`, `example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
