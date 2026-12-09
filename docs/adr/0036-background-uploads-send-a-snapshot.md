# Background uploads send a snapshot and keep the reply's status and headers

Background uploads share ADR-0032's ID-based lifecycle and Android API 34+ user-initiated jobs, with three upload-specific rules: the library uploads its own snapshot of the request body, resends interrupted uploads from byte 0, and returns `{ status, headers }` without a reply body. Owning the snapshot guarantees resends send identical bytes even if the caller edits the source or a temporary grant expires, while omitting the reply body avoids an iOS production gap where bodies received while terminated are not reliably delivered (ADR-0029).

## Considered options

- **Upload the source in place:** iOS background sessions upload only from a file (so multipart forms need one anyway), unpersisted grants do not survive reboots, and callers would have to freeze the source until attach.
- **Fail on first drop:** iOS background sessions retry interrupted uploads on their own and cannot be disabled.
- **Persist the reply body or reject non-2xx with `httpError`:** iOS drops bodies across termination, and rejecting non-2xx would discard the only server headers the caller gets.

## Consequences

- Callers pay extra disk space and copy time for the snapshot until the upload finishes or cancels; the first progress event (`bytesDone: 0`) signals the source may be modified or deleted.
- Online drops resend from byte 0 only after an attempt sent more bytes than every prior attempt; servers may receive duplicate uploads across drops or kills, so apps needing idempotency send an idempotency key.
- Any HTTP reply ends the upload `completed` with `{ status, headers }`; upload IDs have their own namespace apart from downloads, and all other lifecycle rules follow ADR-0032.

## Proof

- Harness covers ID namespace, snapshot isolation after source deletion, `{ status, headers }` without body, cancel cleanup, progress-gated resends, unsupported devices, and picked/asset sources (`example/__tests__/network/backgroundUpload.harness.ts`, `example/__tests__/network/backgroundUploadUnsupported.harness.ts`, `example/__tests__/network/backgroundUpload.android.harness.ts`, `example/__tests__/network/backgroundUpload.ios.harness.ts`).
- Harness asserts that an upload's Android notification shows the caller's `android.notification` title and description, also when a dropped job runs again from the stored record, and the source's name without them (`example/__tests__/network/backgroundUpload.android.harness.ts`).
- Argent asserts an upload finishes across process kill and attaches on relaunch (`.argent/e2e/qa-network-background-upload-survives-kill-ios.yaml`, `.argent/e2e/qa-network-background-upload-survives-kill-android.yaml`).
- Untested: real-iPhone resend behaviour, library-driven iOS resend (simulator `URLSession` retries cut bodies internally), snapshot rebuild after mid-copy process death, real notification Cancel tap, lost-job triggers outside `attachBackgroundUpload()`, and reading a record an older version wrote, without notification fields.
