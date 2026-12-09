# Picked-folder hazards search folders below API 29

On Android, when checking folder `copy` or `move` hazards between picked-folder entries (the `content://` counterpart to ADR-0023), the library falls back to listing subfolders with API 21 queries whenever document IDs do not reveal parentage and `DocumentsContract.isChildDocument` is unavailable (API 23–28) or throws (API 29+). Cloud providers use opaque document IDs that hide ancestry, so without this fallback an entry wrapped from saved access could overwrite its own ancestor and delete the source.

## Considered options

- **Document the gap as a known limit:** free, but loses user data (ADR-0023).
- **`DocumentsContract.findDocumentPath`:** API 26+ only and optional for providers, missing API 23–25 and providers that omit it.
- **Call `isChildDocument` via its hidden provider method:** the library avoids hidden platform APIs.
- **Reject whenever `isChildDocument` throws on API 29+:** a provider whose `isChildDocument` always fails would block every folder `copy` and `move`.

## Consequences

- **Fast paths:** the search runs only when the parent walk stops short of the other entry's tree and `isChildDocument` cannot answer; path-shaped IDs (`root/a/b`, `primary:a/b`) reach their tree root with no extra queries.
- **Failure handling:** a failed search rejects before changing anything (ADR-0023, ADR-0035): no cursor or a loading cursor rejects `ioError`, and a provider refusal rejects `permissionDenied`; a file destination holds nothing and is left to the kind check.
- **Cost and cancellation:** the search lists every subfolder under the destination (for "contains source") or source (for "inside source"), checking cancel before each query and forwarding `CancellationSignal` to the provider.

## Proof

- Android Harness asserts in `example/__tests__/fileSystem/relocationHazards.android.harness.ts` (using `FileSystemTestHooks.skipNextChildDocumentCheck()` on newer APIs, and natively on API 28, plus the provider's `next-is-child` fault on API 29+): copying or moving onto an ancestor or into a descendant rejects `invalidArgument` unchanged for both saved-URI and listed opaque-ID entries; non-hazard moves succeed; missing or loading cursors reject `ioError` and refused listings reject `permissionDenied` before mutating anything; file destinations pass to the kind check; and path-shaped IDs make no extra queries.
- Untested: API 23–27 (example app `minSdk` is 24), `primary:a/b` IDs, overlapping picked trees on one provider, and cancelling mid-search.
