# Overwriting copies swap in at the end

`copy`—and the copy phase of a cross-volume `move`—writes an overwriting copy under a temporary name in the destination's folder and swaps it in only once complete, whether or not an `AbortSignal` is passed. Swapping at the end ensures a cancelled or failed overwrite leaves the existing file or folder untouched, matching ADR-0017's guarantee that a rejected copy leaves nothing new at the destination. A same-volume `move` still renames directly because it cannot be cancelled once started (ADR-0022).

## Considered options

- **Overwrite in place and document data loss on cancel:** simpler and uses no extra space, but destroys user data on the exact path cancellation exists to protect.
- **Swap only for `file://` destinations:** Android picked folders would lose existing content on cancel while iOS picked folders (`file://`) would not.

## Consequences

- **Space and crash leftovers:** the destination needs room for both the old and new copy at once (which can reject `ioError`), and a crash can leave an unswept temporary copy behind.
- **Replacement identity and attributes:** the destination becomes a new entry, so open handles and watchers see replacement rather than in-place writes, and existing attributes (POSIX permissions, iOS `isExcludedFromBackup`, file protection class) are lost and must be reapplied.
- **Directory swap fallback:** iOS uses an atomic directory swap where supported and otherwise falls back (like Android) to moving the old tree aside, installing the temporary tree, and deleting the old tree; install failure attempts to restore the old tree, while failed post-install deletion leaves the old tree behind without rejecting the copy.
- **Android picked folders:** SAF has no replacing rename, so the temporary document is visible during copying and installed past the cancel point by deleting the old document and renaming the temporary one; if installation fails after deleting the old document (including a provider rename, ADR-0035), the completed copy is kept and named in the error.
- **Android in-place exceptions:** a single picked document (no parent folder) and a picked-folder provider lacking rename or delete support overwrite in place, where a cancel or failure leaves partial new bytes.

## Proof

- Harness asserts that a cancelled or failed overwrite keeps the old file or tree; that a paused `file://` overwrite leaves the old file unchanged beside a partial `.nfm-copy-*` file, swaps that temporary file into place on release, keeps an open handle reading old bytes, and routes writes through the temporary file's handle to the installed destination; and that directory-swap fallback restores the old tree on install failure and resolves with the new tree when post-install deletion fails (`example/__tests__/fileSystem/copyCancel.harness.ts`, plus iOS `forceNextCopySwapFallback()` in `example/__tests__/fileSystem/copyCancel.ios.harness.ts`).
- Android Harness asserts in-place overwrite for a single picked document and for a picked-folder provider lacking rename or delete support, and asserts that a failed post-delete install keeps the new copy and names it in the error (`example/__tests__/fileSystem/copyPicked.android.harness.ts`, `example/__tests__/fileSystem/copyPickedFailure.android.harness.ts`).
- Untested: iOS atomic directory swap directly (only outcome is asserted), mid-copy visibility of Android temporary documents, lost attributes (`isExcludedFromBackup`, protection class, POSIX permissions), mid-copy cancel on a picked-folder provider lacking rename/delete, watcher events during an overwrite, and out-of-space `ioError`.
