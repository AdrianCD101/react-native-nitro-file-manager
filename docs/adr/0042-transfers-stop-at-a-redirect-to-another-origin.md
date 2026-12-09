# Transfers stop at a redirect to another origin

Downloads and uploads follow redirects only within the same origin (scheme, host, and port) as the requested URL; a cross-origin redirect returns its `3xx` response instead (downloads reject `httpError` with that status, and uploads resolve with it including the `Location` header). Because callers pass cookies and API keys in `headers` (ADR-0024, ADR-0032), following cross-origin redirects would leak non-`Authorization` headers—and on `307`/`308`, an entire upload body—to another host. Stopping at origin boundaries lets the caller inspect `Location` and explicitly choose the second origin in a follow-up request.

## Considered options

- **Follow cross-origin redirects while stripping headers:** keeps downloads redirecting to signed storage URLs working, but uploads cannot follow without sending their body to the new origin, splitting download and upload semantics.
- **Per-transfer redirect option:** safe-by-default needs no opt-out flag, and callers can already follow a returned `Location` explicitly.
- **Document without blocking:** callers cannot intercept a redirect before sensitive headers are sent.

## Consequences

- Callers whose download URL redirects cross-origin (including `http` → `https` on the same host) receive `httpError` (`3xx`) and must fetch or pass the final URL directly.
- **Background transfer platform difference (OS limit, ADR-0029):** Android background transfers share the same HTTP client and enforce this rule, whereas iOS background `URLSession` tasks never invoke `willPerformHTTPRedirection` and automatically follow cross-origin redirects with system-carried headers.
- Foreground `upload()` buffers the reply body in memory and rejects `networkError` above 16 MiB to bound memory use.

## Proof

- Harness asserts cross-origin redirects (second fixture port) return `3xx` with no request hitting the second port for foreground downloads and uploads (`example/__tests__/network/network.harness.ts`, `example/__tests__/network/upload.harness.ts`) and Android background transfers (`example/__tests__/network/backgroundDownload.android.harness.ts`, `example/__tests__/network/backgroundUpload.android.harness.ts`), while same-origin redirect chains still follow (`example/__tests__/network/network.harness.ts`).
- Harness asserts `upload()` accepts a 16 MiB reply body and rejects `networkError` at 16 MiB + 1 byte (`example/__tests__/network/upload.harness.ts`).
- Untested: which headers iOS background transfers carry across origins, and unparseable `Location` headers.
