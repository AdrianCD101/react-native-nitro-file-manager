# Picked-folder hazards search folders below API 29

On Android 6 to 9 (API 23 to 28), the hazard check for a folder `copy` or `move` between picked-folder entries finds parents the document IDs do not show by listing folders with API 21 queries (decided 2026-11-26). The provider's own answer, `DocumentsContract.isChildDocument`, is public only from API 29. A cloud provider's opaque IDs show no parents, so an entry wrapped from a saved URI knew none, the check passed, and an overwrite onto the folder that held the source removed the source with it.

## Considered options

- **Document the gap as a known limit.** Free, but the failure is lost user data, as in ADR-0023.
- **`DocumentsContract.findDocumentPath`.** API 26 and later, and optional for providers, so it misses API 23 to 25 and any provider that does not implement it.
- **The provider's `isChildDocument` call by its hidden method name.** The library makes no hidden provider calls.

## Consequences

- The search runs only when the parent walk cannot decide, because a side's known parents stop short of the tree the other side lies in, and the provider cannot be asked. Path-shaped IDs (`root/a/b`, `primary:a/b`) reach their tree root, so those pairs make no extra queries. On API 29 and later the provider is asked first, and the search runs only when that call fails (decided 2026-11-27). Before, a failed call read as "does not contain" and the check passed. Rejecting instead was considered: a provider whose call always fails would then block every folder `copy` and `move`.
- A failed search rejects with its own code before anything is created, written or removed, as a failed lookup does in ADR-0023: no cursor, or a cursor still loading, rejects `ioError`; a provider refusal rejects `permissionDenied`. A destination that is a file holds nothing and is left to the kind check.
- Cost: every folder under the searched one is listed, one query each. That is the existing destination for "holds the source" and the source for "lies inside the source". A stop is checked before each listing, and the request's signal reaches the provider.

## Proof

- Android Harness skips the provider's own check with `FileSystemTestHooks.skipNextChildDocumentCheck()`, so a current emulator checks as API 23 to 28 do, on the harness provider's opaque-ID tree. It asserts that a `copy` or `move` onto a folder that holds the source, or into the source's own subtree, rejects `invalidArgument` and changes nothing, for entries wrapped from saved URIs and from listings. It also asserts that a move between such entries that is not a hazard succeeds, that a search meeting a folder still loading or no cursor rejects `ioError` and a refused listing `permissionDenied` before anything changes, that a destination that is a file is left to the kind check, and that path-shaped IDs make no extra provider queries (`example/__tests__/fileSystem/relocationHazards.android.harness.ts`).
- On an API 28 emulator (`DEVICE_API_LEVEL=28`), where the provider cannot be asked, the same suite passes.
- On API 29 and later, Android Harness makes the provider's `isChildDocument` call about one folder throw, through the example provider's one-time `next-is-child` fault. It asserts that the check then searches: a hazard it finds rejects `invalidArgument` with every entry unchanged, a folder still loading rejects `ioError`, a search that finds nothing lets the move go ahead, and path-shaped IDs make the same queries as when the provider answers (same file).
- Untested: API 24 to 27 (the example app needs API 24, so API 23 cannot run it), `primary:a/b` IDs, overlapping picked trees of one provider (the check covers them), and a stop during the search.
