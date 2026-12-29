# Background downloads attach by ID and run as user-initiated jobs

Background downloads survive suspension and process death through three `Network` methods—`backgroundDownload()` (keyed by a caller-supplied `id`), `pendingBackgroundDownloads()`, and `attachBackgroundDownload()`—rather than stateful task objects (ADR-0024). On Android they run as user-initiated data transfer jobs (API 34+; below API 34 `supportsBackgroundDownloads` is `false` and starts reject `unsupported`), avoiding a `dataSync` foreground service that forces every consuming app targeting Android 14+ to file a Play Console declaration. Background uploads share this lifecycle and job architecture (ADR-0036).

## Considered options

- **WorkManager / `dataSync` foreground service below API 34:** merging `dataSync` forces Play Console declarations on every consuming app; making it opt-in adds a second engine and WorkManager dependency (support remains additive later by flipping `supportsBackgroundDownloads` to `true`).
- **Single start-or-attach call, or library-generated IDs:** combining them risks answering a fresh start with a stale outcome; generated IDs cannot be returned without a task handle.
- **Picked-folder destinations:** iOS background launches can time out before a provider copy finishes, and the library would have to manage its own saved access per transfer.
- **Public pause via iOS `URLSession` resume data:** differs by platform and cannot take a new URL or send `If-Range` (ADR-0024).

## Consequences

- **Destinations and resume:** requires app-owned destinations (no picked folders) and exposes no `resumable` option or JS resume data (iOS uses `URLSession` resume data internally after a system cancel).
- **Start and refusal rules:** starting requires the foreground app on both platforms (`notForeground`, ADR-0002) because Android only schedules user-initiated jobs while visible; a denied Android `RUN_USER_INITIATED_JOBS` app op rejects `permissionDenied`. Unsupported devices resolve `[]` on list and reject `notFound` on attach (ADR-0029).
- **External stops and recovery:** external stops (kills, reboots, Task Manager, iOS switcher swipes) leave records `active`. After kills, Android keeps jobs registered and may hold them until its next check; lost jobs (e.g. reboot—no boot permission is merged) are rescheduled best-effort on foreground `Network` calls (`Network` creation, `pendingBackground*()`, `attachBackground*()` on an `active` record).
- **Retries, cancellation, and privacy:** online drops retry only after attempts that received new bytes (and iOS stops restarting in the same launch after a zero-byte system re-cancel). Only caller cancel or tapping Cancel on the Android notification ends a transfer `cancelled`. Background sessions share no cookies or credentials (ADR-0024), store records in Android no-backup / iOS first-unlock storage, and merge only `RUN_USER_INITIATED_JOBS` and `ACCESS_NETWORK_STATE` (not `POST_NOTIFICATIONS`).

## Proof

- Harness covers ID rules, `notForeground`, simulated denied `RUN_USER_INITIATED_JOBS` (`permissionDenied`), cancel cleanup, progress-gated retries, lost-job recovery via `attachBackgroundDownload()`, notification Cancel, no shared cookies, iOS restart guard, and unsupported devices (`example/__tests__/network/backgroundDownload.harness.ts`, `example/__tests__/network/backgroundDownloadUnsupported.harness.ts`, `example/__tests__/network/backgroundDownload.android.harness.ts`, `example/__tests__/network/backgroundDownload.ios.harness.ts`).
- Harness asserts that a download's Android notification shows the caller's `android.notification` title and description, also after the file is named and when a dropped job runs again from the stored record, and the file's name without them (`example/__tests__/network/backgroundDownload.android.harness.ts`).
- Jest asserts the Android manifest merges only `INTERNET`, `RUN_USER_INITIATED_JOBS`, and `ACCESS_NETWORK_STATE` (`example/__tests__/unit/androidManifest.test.ts`).
- Argent asserts completion across process kill and relaunch attach (`.argent/e2e/qa-network-background-download-survives-kill-ios.yaml`, `.argent/e2e/qa-network-background-download-survives-kill-android.yaml`), Android resuming a held job on reopen (`.argent/e2e/qa-network-background-download-waiting-job-android.yaml`), and a download finishing with `POST_NOTIFICATIONS` denied (`.argent/e2e/qa-network-background-download-notifications-denied-android.yaml`).
- Untested: an Android background download starting over when the server ignores `If-Range` (the foreground resume tests cover the shared code), lost-job triggers outside `attachBackgroundDownload()`, real denied `RUN_USER_INITIATED_JOBS`, reboot/Task Manager/real-iPhone force-quit, real notification Cancel tap, full-disk/crash-window races, iOS shared credential store, iOS manual `Content-Length` rejection, and reading a record an older version wrote, without notification fields.
