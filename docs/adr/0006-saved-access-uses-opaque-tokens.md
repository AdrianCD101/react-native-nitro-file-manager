# Saved access uses opaque tokens

`persist()` stores each registration in library-owned, app-private storage and returns an opaque ID token (`nfm-picker:2:<ios|android>:<uuid>`) rather than encoding a bookmark or URI. Each `persist()` creates an independent registration, and the underlying grant is released only when no registration and no active access lease needs it. Keeping an app-private registry makes `forget()` exact, prevents interrupted writes from leaving half-written registrations, and ensures forgetting one registration leaves other holders intact.

## Considered options

- **Encode the bookmark or URI directly in the token:** cannot cleanly track independent registrations or coordinate grant release across live holders.

## Consequences

- The registry is excluded from device backups on both platforms (Android no-backup directory; iOS excludes its folder on every write), so saved access does not survive a backup restore and a restored app picks again.

## Proof

- Harness asserts the token format, that forgetting one of two registrations keeps the other (`example/__tests__/picker/picker.harness.ts`, `example/__tests__/picker/pickerGrants.android.harness.ts`), and that the grant stays alive until the last holder releases it once (`example/__tests__/picker/pickerFinalRelease.harness.ts`).
- Argent asserts that saved access from a real pick still works after the app is killed and relaunched (`.argent/e2e/qa-pickers-grant-survives-kill-ios.yaml`, `.argent/e2e/qa-pickers-grant-survives-kill-android.yaml`).
- Harness asserts that an interrupted write is never read as a registration, and that a failed `forget()` keeps the registration restorable (`example/__tests__/picker/pickerFaults.harness.ts`).
