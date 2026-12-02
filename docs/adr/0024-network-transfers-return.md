# Network transfers return, limited to plain HTTP

Downloads and uploads come back into this package as a `Network` root (decided 2026-11-25), reversing their removal on 2026-09-15. They were removed because each next ask (retries, resumable uploads, auth refresh, background upload) could be refused only by policy. The new scope rule gives a reason instead: the library moves one file's bytes between a local file and one URL, and owns only what native code must do for that move (streaming to and from disk, progress, cancel, resume, and carrying on while the app is suspended), over plain HTTP that every server speaks. Anything that needs knowledge of one server or of the user's account stays with the app. Transfers live in this package rather than a companion because they need its native file layer: Android `content://` sources and picked-folder destinations, iOS scoped access, and the overwrite and swap rules of `copy`.

## Considered options

- **A companion package with a peer dependency, as planned when they were removed.** Only URI strings would cross the boundary, so it would repeat grant handling and placement natively and could not take a `File` or `Directory`.
- **Keep network out.** Download had a real argument even then: `fetch` cannot stream a large body to disk with progress.
- **Restore the old task objects** (`DownloadTask` and `UploadTask` with `start`, `cancel`, `pause` and `state`). They predate ADR-0001 and ADR-0017 reaching file requests.

## Consequences

- The rule answers the old asks: retry policy, auth and token refresh, and server-specific upload protocols such as tus or S3 multipart stay with the app; the app passes `headers` per request. Background upload is in scope (ADR-0036). Download resume over HTTP `Range` is in, and restarting after the OS stops a transfer is resume, not retry.
- A transfer is a request: `download` and `upload` take `signal` and `onProgress`, follow ADR-0001 and ADR-0017, and native code keeps a started transfer alive until it settles (ADR-0003).
- Pause is a cancel with `resumable: true`. Once a partial file exists, it stays and the error carries resume data, also after a dropped connection, so there is no `paused` error code. The partial file is made when a 2xx reply arrives, so a stop or a dropped connection before that leaves none and no resume data. The destination must have room for a partial file: on Android a bare picked document has none, and `resumable: true` for one rejects `invalidArgument` before any request.
- A resume can take a new URL, such as a re-signed one. A request that continues a partial file sends `Range` and `If-Range` with the original reply's validator, so a file that changed starts over instead of being spliced. When the original reply had no validator, the resume sends neither and starts over from the first byte. Both platforms write the partial file themselves and resume with `Range`; iOS does not use URLSession's opaque resume data.
- The app owns partial files: `discardResumeData` deletes one, and nothing sweeps them, as with ADR-0018's crash leftovers. A resume whose partial file is gone starts over.
- Download destinations match `copy`, Android picked folders included, through ADR-0018's swap.
- Background downloads are ADR-0032.

## Proof

- Harness asserts `cancelled` for an aborted download and upload (`example/__tests__/network/network.harness.ts`, `example/__tests__/network/upload.harness.ts`). For resume it asserts a stop that keeps the partial file and returns resume data, `If-Range` on the resumed request, a restart when the validator changed or the partial file is gone, and `discardResumeData` (`example/__tests__/network/resume.harness.ts`). It also asserts that a failed or aborted overwriting download keeps the old file (`example/__tests__/network/network.harness.ts`).
- Harness asserts that `upload` rejects `networkError` for a reply cut inside its body although the server received the whole request (`example/__tests__/network/upload.harness.ts`), and that a download whose connection closes before its `Content-Length` rejects `networkError` and leaves no file (`example/__tests__/network/network.harness.ts`). Before 2026-12-01, iOS resolved such an upload with the cut body (status 201, 500 of 1,500 characters), because URLSession ended the task without an error; iOS now compares the body with `Content-Length`, as OkHttp does on Android. On the iOS 27.2 simulator a cut download body raised the error by itself, so that check ran in no test.
- Harness asserts that a partial file stays as it was while other downloads into its folder complete or stop, and that it still resumes (`example/__tests__/network/resume.harness.ts`).
- Untested: a resumable stop or dropped connection before the partial file exists, which leaves no resume data, and Android's `invalidArgument` for `resumable: true` onto a picked document without its folder.
