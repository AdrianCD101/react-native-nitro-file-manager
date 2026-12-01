# One system screen at a time, never shown later

Picker, `share()` and `open()` share one presentation gate. A second call while a session is active fails at once with `invalidArgument`; it does not queue. A call while the app is not the foreground app fails the same way, and nothing is shown later when the app returns (decided 2026-10-01). We fail instead of queueing because a system screen that pops up after the user moved on is worse than an error the caller can retry once `AppState` is `active`.

## Consequences

Both are Android-only and accepted.

- `share()` or `open()` straight after a Picker promise settles can fail, because the picker screen is still closing. Seen with the AS-18 open-viewer QA driver on 2026-09-29; the pattern is rare.
- `share()` or `open()` straight after an earlier share's session ends can fail even though `AppState` is already `active`. When the recipient's Activity finishes quickly, the app resumes and frees the gate before Android reports lost window focus. Focus returns tens of milliseconds later, and until then the app is not the foreground app, so a caller that shares back to back retries after a short delay. Reproduced by the back-to-back case in `shareReceiver.android` on 2026-11-24; a person cannot start a second share that fast.

## Proof

- Harness asserts that a second pick, export, `open()` or `share()` rejects `invalidArgument` while the gate is held (`example/__tests__/picker/pickerGate.harness.ts`, `example/__tests__/sharing/openWith.harness.ts`, `example/__tests__/sharing/shareReceiver.android.harness.ts`), and that a `share()` or `open()` started in the background rejects before preparing anything (`example/__tests__/sharing/shareBackground.harness.ts`).
- The reproduction on 2026-11-24 caught a back-to-back share rejecting `invalidArgument` with the foreground error after the first share released the gate. Android's event log showed the host resuming before its window lost focus. The current Harness case retries that refusal if it occurs and asserts that each share reaches the receiver (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
