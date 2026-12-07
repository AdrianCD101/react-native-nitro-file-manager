# Transfers stop at a redirect to another origin

A download or upload follows a redirect only within the origin of the URL the app passed: the same scheme, host and port (decided 2026-12-07). A redirect to another origin is not followed. Its 3xx reply is the transfer's reply: a download rejects `httpError` with that status, and an upload resolves with it, `location` header included. The app passes credentials in `headers` (ADR-0024, ADR-0032), and before this a transfer followed a redirect wherever it pointed. On Android, OkHttp drops only `Authorization` on a redirect to another host, so a cookie or an API key header went along, and on a 307 or 308 so did an upload's whole body. What `URLSession` carried over on iOS was not measured.

## Considered options

- **Follow, and drop the caller's headers when the origin changes.** A download from an API that redirects to a signed storage URL would keep working. But an upload cannot follow without sending its body to the new origin, so uploads would stop anyway and the two would differ. The app can follow a `location` itself in one more call, and then it has chosen the second origin.
- **An option per transfer.** ADR-0040 settled the API, and the safe behaviour needs no option.
- **Leave it and document it.** The app cannot see a redirect before its headers are sent.

## Consequences

- An app whose download URL redirects to another origin now gets `httpError` with a 3xx status. It has to ask for the final URL first, or pass that URL.
- A URL that redirects from `http` to `https` on the same host is another origin.
- Background transfers on iOS are outside this rule. Apple's documentation says the redirect callback is called "only for tasks in default and ephemeral sessions" and that "tasks in background sessions automatically follow redirects" ([`urlSession(_:task:willPerformHTTPRedirection:newRequest:completionHandler:)`](<https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession(_:task:willperformhttpredirection:newrequest:completionhandler:)>)), so a background download or upload on iOS still follows a redirect to any origin, with whatever headers the system carries over.
- On Android the rule also covers background transfers, which use the same client.
- `upload` keeps the reply's body in memory, so it now rejects `networkError` for a body over 16 MiB instead of growing until the app runs out of memory.

## Proof

- Harness asserts that a download and an upload whose URL redirects to the fixture server's second port end with the 3xx status, and that the second port records no request from them (`example/__tests__/network/network.harness.ts`, `example/__tests__/network/upload.harness.ts`). On Android it asserts the same for a background download and a background upload (`example/__tests__/network/backgroundDownload.android.harness.ts`, `example/__tests__/network/backgroundUpload.android.harness.ts`).
- Harness asserts that a redirect chain within one origin is still followed (`example/__tests__/network/network.harness.ts`).
- Harness asserts that an upload resolves with a reply body of 16 MiB and rejects `networkError` for one byte more (`example/__tests__/network/upload.harness.ts`).
- Untested: which headers an iOS transfer carried to another origin before this, which headers an iOS background transfer still carries there, and a redirect whose `Location` does not parse.
