# Relocation hazards compare real paths

`copy` and `move` on `file://` resolve symlinked parent folders on both sides (with or without `overwrite`) before checking whether the destination equals, lies inside, or contains the source. One folder can have multiple spellings—such as `/var` vs `/private/var` on iOS or `/sdcard` vs `/storage` on Android—so string comparison alone misses aliases and lets an overwrite delete its own source or copy a folder into its own subtree. Resolving parent paths catches those aliases before any bytes are written or removed.

## Considered options

- **Compare paths as written and document aliases as a known gap:** costs nothing, but the failure destroys user data, and system or picked-URL aliases appear outside caller control.
- **Compare device and inode identity instead of paths:** catches the same-entry case, but cannot detect ancestor/descendant relationships without walking parents and fails when the destination does not exist yet.

## Consequences

- **Lookup cost and failure handling:** each `file://` `copy` or `move` performs one extra lookup per side and rejects before mutating disk state on failure, with two fallbacks: on iOS, an unreadable source parent (`permissionDenied`, normal for picked entries whose parent lies outside the grant) falls back to opening the source itself; on Android, `File.getCanonicalPath` exposes no errno so failures reject `ioError` and an unsearchable parent stays as written.
- **Scope of resolution:** only existing parent folders are resolved (a missing destination resolves through its deepest existing parent with remaining segments appended), leaving leaf names untouched because the library never follows a leaf symlink.
- **Dual comparison and preserved URIs:** given paths are compared before resolved paths so case-insensitive volumes do not hide given-path matches; resolution is for hazard checking only, so I/O uses the given paths and a moved entry's `uri` stays as written.
- **Android picked folders (`content://`):** have no symlinks; multi-URI aliasing is checked by document IDs instead (ADR-0031).
- **Not covered:** two names differing only in letter case on a case-insensitive volume (such as the iOS Simulator on a default macOS filesystem).

## Proof

- Harness asserts that copying or moving a folder into its own subtree through a symlinked alias or through given-path spelling rejects `invalidArgument`, that a moved entry's `uri` stays as written, and that a file or folder inside an unreadable parent still copies while remaining protected from subtree hazards (`example/__tests__/fileSystem/relocationHazards.harness.ts`).
- Platform Harness asserts that overwriting `file://` `copy` and `move` stop at a failed parent lookup leaving source and destination intact: iOS rejects `permissionDenied` on an unreadable destination parent (`example/__tests__/fileSystem/relocationHazards.ios.harness.ts`), and Android rejects a symlink loop in the source parent with `ioError` on API 37+ or `ioError`/`invalidPath` below (`example/__tests__/fileSystem/relocationHazards.android.harness.ts`).
- Untested: an unsearchable Android parent folder (the locked Harness folder stays searchable), and on Android another app swapping a subfolder for a symlink mid-walk during a `file://` remove, copy, or list (Android checks by descriptor then re-reads by path; iOS walks by descriptor).
