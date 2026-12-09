# Share copies are kept for about 24 hours

Share copies expire 24 hours after the share sheet shows and are swept on a later share, with no public share-cache API. This is a cleanup policy rather than a retention guarantee: idle copies can stay longer if no share runs, and the OS can clear cache files sooner. Because the library cannot know when a receiving app finishes reading (ADR-0011), a time-based sweep bounds cache growth without cutting off active recipients prematurely.

## Proof

- Harness asserts, with an injected clock, that a sweep gives an armed orphan a 24-hour expiry, removes an expired batch, and keeps a younger one (`example/__tests__/sharing/shareRecovery.harness.ts`).
- Harness asserts that a new share gets an expiry 24 hours after its session starts, on iOS (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`) and Android (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Harness asserts that a share sweeps before preparation: an injected sweep failure rejects the share with no share copy made (`example/__tests__/sharing/shareFaults.harness.ts`).
