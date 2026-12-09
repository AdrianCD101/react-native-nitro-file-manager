# One system screen at a time

Picker, `share()`, and `openWith()` share one presentation gate. A call made while a session holds the gate rejects immediately with `busy`, and a call made outside the foreground app rejects immediately with `notForeground`. Calls fail fast instead of queueing so a delayed system screen never pops up after the user has moved on; callers can retry once `AppState` is `active`.

## Consequences

- **Android — right after a Picker request settles:** `share()` or `openWith()` can still fail while the chooser Activity finishes closing.
- **Android — back-to-back shares:** a second `share()` or `openWith()` can reject `notForeground` even when `AppState` is `active`, because a fast-finishing recipient Activity lets the app resume and free the gate tens of milliseconds before Android restores window focus; rapid programmatic callers retry after a short delay.

## Proof

- Harness asserts that a second pick, export, `openWith()`, or `share()` rejects `busy` while the presentation gate is held (`example/__tests__/picker/pickerGate.harness.ts`, `example/__tests__/sharing/openWith.harness.ts`, `example/__tests__/sharing/sharing.harness.ts`), with a refused `share()` starting no session and preparing no share copies. It also asserts that `share()` or `openWith()` started out of the foreground rejects `notForeground` before preparation (`example/__tests__/sharing/shareBackground.harness.ts`).
- Harness asserts that `pickFile` (copy and open mode), `pickFiles`, `pickDirectory`, and `exportFile` (with and without a renamed copy) started in a simulated background reject `notForeground` with the same message as sharing, start no session, leave the presentation gate free and leave no staging, show nothing on return, and allow a fresh pick afterward (`example/__tests__/picker/pickerBackground.harness.ts`). On iOS, a foreground scene with no window rejects `unknown`.
- Harness runs back-to-back shares on Android, retrying a transient `notForeground` refusal if window focus lags, and asserts each share reaches the receiver (`example/__tests__/sharing/shareReceiver.android.harness.ts`).
- Untested: real backgrounding (Harness simulates it via test hooks, so neither an iOS background scene nor a paused/stopped Android host Activity is exercised) and Android below API 26.
