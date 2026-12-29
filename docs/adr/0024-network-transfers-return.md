# Network transfers stay limited to plain HTTP

`Network` lives in this package—rather than a companion—and is scoped strictly to moving one file's bytes between a file and one URL over plain HTTP. Native code owns only what JS `fetch` cannot do reliably: streaming to and from disk, progress, cancellation, HTTP `Range` resume, and background transfers (ADR-0032, ADR-0036), while server- or account-specific concerns stay with the app. Keeping `Network` inside this package avoids duplicating native file access for Android `content://` sources, picked-folder destinations, iOS grants, and ADR-0018's overwrite swap.

## Considered options

- **Companion package with a peer dependency:** only URI strings would cross the package boundary, duplicating grant handling and placement natively without accepting `File` or `Directory` objects directly.
- **Omit networking altogether:** JS `fetch` cannot stream large bodies to and from disk with progress or survive app suspension.
- **Stateful task objects (`DownloadTask` / `UploadTask` with `start`, `pause`, `cancel`, `state`):** breaks from the request model established by ADR-0001 and ADR-0017.

## Consequences

- **Scope boundary:** retries, auth/token refresh, shared cookie or credential stores, and server-specific upload protocols (tus, S3 multipart) stay with the app via per-request `headers`; restarting after an OS interruption counts as resume, not retry.
- **Request lifecycle:** foreground `download()` and `upload()` take `signal` and `onProgress`, follow ADR-0001 and ADR-0017, and stay alive natively until settled even when JS drops the Promise (ADR-0003).
- **Pause and resume (foreground `download()` only):** pausing is cancelling with `resumable: true` (no `paused` error code). A partial file is created once a `2xx` reply arrives—stopping or dropping before then leaves no partial file or resume data—and Android bare picked documents (no parent folder) reject `resumable: true` with `invalidArgument`. Resuming may take a new URL and sends `Range` and `If-Range` with the original validator (restarting from byte 0 if absent or changed); because some CDNs ignore `If-Range` and send the rest of a changed file, a reply whose own validator differs also restarts, rather than joining two versions; both platforms write partial files directly rather than using URLSession's opaque resume data (background downloads differ—ADR-0032).
- **Partial-file ownership:** callers own partial files and delete them with `discardResumeData()` (nothing sweeps them); resuming after a partial file is removed starts over.
- **Destinations:** foreground downloads accept the same destinations as `copy`—including Android picked folders via ADR-0018's swap—while background transfers use app-owned destinations (ADR-0032, ADR-0036).

## Proof

- Harness asserts that cancelled downloads and uploads reject `cancelled`, dropped-promise transfers still complete, failed or cancelled overwriting downloads keep the old file, cut-body uploads and short-`Content-Length` downloads reject `networkError` (`example/__tests__/network/network.harness.ts`, `example/__tests__/network/upload.harness.ts`), and on Android a cancelled picked-folder overwrite keeps the old document while a failed install keeps the completed download and names it in the error (`example/__tests__/network/network.android.harness.ts`, `example/__tests__/network/downloadPickedFailure.android.harness.ts`).
- Harness asserts that a resumable cancel keeps the partial file and returns resume data, sends `If-Range` on resume, restarts when the validator changed (also when the server ignores `If-Range`) or the partial file is gone, keeps partial files untouched by sibling downloads, and removes them via `discardResumeData()` (`example/__tests__/network/resume.harness.ts`).
- Untested: a resumable cancel or dropped connection before a `2xx` reply creates the partial file; Android `invalidArgument` for `resumable: true` on a single picked document; iOS's manual download `Content-Length` check (URLSession raises its own error on a cut body); and on iOS, another actor replacing a kept partial file with a symlink before resume (`open` omits `O_NOFOLLOW`, though size measurement does not follow symlinks).
