# Caller headers and upload bodies stay at the requested origin

Callers pass cookies and API keys in `headers` (ADR-0024, ADR-0032), so nothing a caller supplies follows a redirect to another origin (scheme, host, or port). Downloads follow such a redirect with only the library's own headers (`Range`, `If-Range`, and `Accept-Encoding: identity`), because hosts redirect large files to CDNs and signed storage URLs, and a `GET` without the caller's headers has nothing to leak. Uploads stop there and resolve with the `3xx` reply, including its `Location` header, because following would send the file itself.

## Considered options

- **Stop downloads at another origin too:** gives downloads and uploads one rule, but a rejected download carries no `Location`, so the app needs a request of its own to find the file, and another each time a signed URL expires.
- **Strip only known credentials such as `Authorization`:** API keys travel in custom headers the library cannot recognise.
- **Per-transfer redirect option:** the default leaks nothing, so there is nothing to opt out of, and an upload's caller can follow the returned `Location` explicitly.

## Consequences

- Within the origin a download keeps all of the caller's headers; on iOS the library puts back the ones URLSession drops from every redirect, such as `Authorization`.
- Once a download's redirects leave the origin, the caller's headers stay off, even when a later redirect returns to it.
- Downloads keep no cookies, so one that a redirect's reply sets is not sent on, within the origin either.
- `http` → `https` on the same host is another origin, so a download follows it without `headers`. `https` → `http` is never followed: the download rejects `httpError` with the `3xx` status.
- A download's bytes can come from an origin the app did not name; an app that needs one exact file compares its hash.
- **Background transfer platform difference (OS limit, ADR-0029):** Android background transfers enforce these rules, whereas iOS background `URLSession` tasks never invoke `willPerformHTTPRedirection` and automatically follow cross-origin redirects with system-carried headers.
- Foreground `upload()` buffers the reply body in memory and rejects `networkError` above 16 MiB to bound memory use.

## Proof

- Harness asserts that a download redirected to another origin (second fixture port) sends it the library's headers and none of the caller's, for foreground downloads (`example/__tests__/network/network.harness.ts`), resumes (`example/__tests__/network/resume.harness.ts`), and Android background downloads (`example/__tests__/network/backgroundDownload.android.harness.ts`); that the caller's headers stay off when the redirects return to the first origin, and go along within it; that a cookie set by a redirect's reply is not sent on; and that endless redirects between two origins reject `networkError` (`example/__tests__/network/network.harness.ts`).
- Harness asserts that an upload redirected to another origin returns the `3xx` with no request hitting the second port, in the foreground (`example/__tests__/network/upload.harness.ts`) and in the background on Android (`example/__tests__/network/backgroundUpload.android.harness.ts`).
- Harness asserts that a `Location` at another origin that is not ASCII is followed by a download (`example/__tests__/network/network.harness.ts`), and that an upload resolves with that `3xx` reply (`example/__tests__/network/upload.harness.ts`; on iOS, URLSession decodes the value as Latin-1).
- Harness asserts `upload()` accepts a 16 MiB reply body and rejects `networkError` at 16 MiB + 1 byte (`example/__tests__/network/upload.harness.ts`).
- Untested: redirects between `http` and `https` (the fixture server has no TLS), which headers iOS background transfers carry across origins, and unparseable `Location` headers.
