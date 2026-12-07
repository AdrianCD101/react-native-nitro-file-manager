# Saved access uses opaque tokens

`persist()` stores saved access in library-owned, app-private storage and returns a token of the form `nfm-picker:2:<ios|android>:<uuid>`. The token is only an ID: it is not a bookmark or a URI packed into a string. Each `persist()` creates its own saved access, and the underlying grant is released only when no saved access and no live object needs it. This replaces an earlier decision where the token was the bookmark or the URI itself. We chose this so `forget()` can be exact, a failed or interrupted write never leaves a half-written registration, and one `forget()` never cuts off another holder.

The registry is excluded from device backups on both platforms: Android keeps it in the no-backup directory, and iOS flags its folder on every write. Saved access therefore does not survive a restore from backup, and a restored app picks again.

## Proof

- Harness asserts the token format, and that forgetting one of two registrations keeps the other (`example/__tests__/picker/picker.harness.ts`, `example/__tests__/picker/pickerGrants.android.harness.ts`), and that the grant is kept while a holder lives and released once by the last one (`example/__tests__/picker/pickerFinalRelease.harness.ts`).
- Argent asserts that saved access from a real pick still works after the app is killed and relaunched (`.argent/e2e/qa-pickers-grant-survives-kill-ios.yaml`, `.argent/e2e/qa-pickers-grant-survives-kill-android.yaml`).
- Harness asserts that an interrupted write is never read as a registration, and that a failed `forget()` keeps the registration restorable (`example/__tests__/picker/pickerFaults.harness.ts`).
