# Overwriting copies swap in at the end

`copy`, and the copy phase of a cross-volume `move`, write an overwriting copy under a temporary name in the destination's folder and swap it in only when it is complete (decided 2026-10-08). Before this, an overwrite truncated the old file, or removed the old tree, before copying. We chose the swap so that a stopped or failed copy leaves the old file or folder untouched, which the cancel promise needs: a rejected copy leaves nothing new at the destination. An app that overwrites last week's backup in a Drive folder must not lose it when the user stops halfway.

## Considered options

- **Keep overwriting in place, and document that a stop loses the old content.** Simpler, and needs no extra space, but it loses user data on the very path cancellation exists for.
- **Swap only for `file://` destinations.** Android picked folders would lose old content on a stop, while iOS picked folders, which are `file://`, would not.

## Consequences

- The device needs room for the old and the new copy at once. An overwrite that used to fit can now fail `ioError` for lack of space.
- The destination becomes a new file. A watcher or an open handle on the old file sees it replaced, not written.
- Attributes set on the old file are lost, including POSIX permissions on both platforms and iOS `isExcludedFromBackup` and file protection class. Callers must reapply any required attributes after the copy completes.
- iOS uses an atomic directory swap when the filesystem supports it. If the swap fails for a reason other than a missing destination, it falls back to moving the old tree aside, installing the staged tree, and removing the old tree, like Android. Installation failure attempts to restore the old tree; failed removal after installation leaves a crash leftover without rejecting the copy.
- Android picked folders have no replacing rename, so the old document is removed and then the temporary one renamed. That gap is after the point of no return, so a stop cannot land in it. The temporary document is visible in the folder while it copies.
- An Android picked-folder swap first checks the staged document's rename flag and the old document's delete flag. If either is absent, it removes staging and overwrites in place, as before. A single picked document has no folder for staging, so it is overwritten in place too. In both exceptions a stop or failure leaves the document holding part of the new content.
- If a failure comes after the old document is deleted, cleanup keeps the completed new copy, even when the provider renamed it. The error identifies that copy so callers can recover it.
- A crash can leave a temporary copy behind. Nothing sweeps it; the README says so.
- The swap applies with or without a `signal`, so a failed overwrite is safe too.
- A same-volume `move` is unchanged: it renames over a file and removes an existing non-empty tree first. It cannot be cancelled once started, so the swap does not apply.

## Proof

- Harness asserts that a stopped or failed overwrite keeps the old file or tree (`example/__tests__/fileSystem/copyCancel.harness.ts`). On Android picked folders it asserts that a provider without rename or delete support, and a single picked document, are overwritten in place, and that a failed installation keeps the new copy and names it in the error (`example/__tests__/fileSystem/copyPickedFailure.android.harness.ts`, `example/__tests__/fileSystem/copyPicked.android.harness.ts`).
- On iOS and Android, Harness parks a `file://` overwrite after the first chunk. The old file is unchanged and a partial `.nfm-copy-*` file sits beside it. After release, only the destination name remains. An open handle to the old file still reads the old bytes, and a write through the staged file's handle reaches the installed destination, proving the staged file itself was swapped in (`example/__tests__/fileSystem/copyCancel.harness.ts`).
- On iOS, Harness forces the directory-swap fallback and checks that it replaces the old tree and leaves no staging (`example/__tests__/fileSystem/copyCancel.ios.harness.ts`, `forceNextCopySwapFallback()`).
- Untested directly: the atomic folder swap on iOS, and on Android picked folders the temporary document while it copies; only their outcome is asserted.
- Harness forces the folder fallback, on iOS through `forceNextCopySwapFallback()` while Android always takes it. When installing the staged tree fails, the copy rejects with the install's error and the old tree is back in place. When the old tree cannot be removed after the install, the copy resolves with the new tree in place and the old tree left beside it (`example/__tests__/fileSystem/copyCancel.harness.ts`).
- Untested: the attributes an overwrite loses. No test sets POSIX permissions, `isExcludedFromBackup` or a file protection class on the old file and reads them after.
- Untested: a stop or failure during the in-place overwrite of a picked folder whose provider lacks rename or delete (only a single picked document is stopped part-way), what a watcher sees of an overwrite, and an overwrite that fails `ioError` for lack of space.
