# One system screen at a time, never shown later

Picker, `share()` and `openWith()` share one presentation gate. A second call while a session is active fails at once with `busy`; it does not queue. A call while the app is not the foreground app fails at once with `notForeground`, and nothing is shown later when the app returns (decided 2026-10-01). We fail instead of queueing because a system screen that pops up after the user moved on is worse than an error the caller can retry once `AppState` is `active`.

## Consequences

- The two refusals have codes of their own (decided 2026-12-01): `busy` for a held gate and `notForeground` for an app that is not the foreground app. Both were `invalidArgument` until then, the code for a bad argument, so a caller could tell a refusal worth retrying from a programmer error only by parsing the message. Callers branch on the code, not the message. Nothing was released yet, so no app depended on the old code. The rule itself, fail and never queue, is unchanged.

Two more are Android-only and accepted:

- `share()` or `openWith()` straight after a Picker promise settles can fail, because the picker screen is still closing. Seen with the AS-18 open-viewer QA driver on 2026-09-29; the pattern is rare.
- `share()` or `openWith()` straight after an earlier share's session ends can fail even though `AppState` is already `active`. When the recipient's Activity finishes quickly, the app resumes and frees the gate before Android reports lost window focus. Focus returns tens of milliseconds later, and until then the app is not the foreground app, so a caller that shares back to back retries after a short delay. Reproduced by the back-to-back case in `shareReceiver.android` on 2026-11-24; a person cannot start a second share that fast.

## Proof

- Harness asserts that a second pick, export, `openWith()` or `share()` rejects `busy` while the gate is held (`example/__tests__/picker/pickerGate.harness.ts`, `example/__tests__/sharing/openWith.harness.ts`, `example/__tests__/sharing/sharing.harness.ts`), the refused `share()` counting no presentation and making no batch. It also asserts that a `share()` or `openWith()` started in the background rejects `notForeground` before preparing anything (`example/__tests__/sharing/shareBackground.harness.ts`).
- Harness asserts that `pickFile` (copy and open mode), `pickFiles`, `pickDirectory` and `exportFile` (with and without a renamed copy) started in a simulated background reject `notForeground` with the same message as sharing, count no presentation, hold no gate and leave no staging, and that after the return nothing refused is shown and a fresh pick reaches the chooser (`example/__tests__/picker/pickerBackground.harness.ts`). The iOS picker had no foreground check until 2026-12-02: with no foreground scene it rejected `unknown`, the code it still uses for a foreground scene with no window.
- The reproduction on 2026-11-24 caught a back-to-back share rejecting with the foreground error, then `invalidArgument` and now `notForeground`, after the first share released the gate. Android's event log showed the host resuming before its window lost focus. The current Harness case retries that refusal if it occurs and asserts that each share reaches the receiver (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Untested: a real background. The Harness cases simulate it through the test hooks, so neither iOS with no foreground-active scene nor an Android host Activity that is really paused or stopped is driven, nor Android below API 26.
