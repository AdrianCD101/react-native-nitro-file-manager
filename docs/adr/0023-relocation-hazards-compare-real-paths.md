# Relocation hazards compare real paths

`copy` and `move` on `file://` resolve symlinked parent folders on both sides before they check whether the destination is the source, lies inside it, or contains it (decided 2026-11-24). This replaces an earlier rule that compared paths only as written. One folder can have two names: on iOS `/var` is a symlink to `/private/var`, and on Android `/sdcard` is a symlink into `/storage`. A check that compares text sees two different paths, so an overwriting copy or move can delete its own source, and a copy into its own subtree can keep copying itself. Expo fixed the same family of bugs by comparing real paths (expo/expo#53665); we take the idea, not the code.

## Considered options

- **Keep comparing paths as written, and document aliases as a known gap.** It costs nothing, but the failure is lost user data, and the alias can come from the system or a picked URL rather than from the app's own code, so a caller cannot see it coming.
- **Compare file identity (device and inode) instead of paths.** It catches the same-entry case, but it cannot tell whether one folder contains another without walking parents, and the destination often does not exist yet.

## Consequences

- Each `copy` or `move` on `file://` makes one extra filesystem lookup per side. If a lookup fails, the call rejects with that failure's error code, before anything is written or removed. Two exceptions:
  - On iOS, when the source's parent folder refuses to open (`permissionDenied`), the source itself is opened instead. A copy never opens its source's parent, and a picked file's or folder's parent lies outside its grant, so rejecting would break copying a picked item. Comparing the path as written instead would let `/var` miss `/private/var` again.
  - On Android, the lookup (`File.getCanonicalPath`) does not report its errno, so a failed lookup rejects `ioError`. A parent it cannot search is left as written, as the lookup's own fallback.
- A destination that does not exist yet is resolved through its deepest existing parent, with the rest of the path appended as written.
- Only parent folders are resolved. The leaf name is compared as written, because the library never follows a symlink at the leaf.
- The paths as given are compared first, then the resolved ones. A resolved parent comes back in the volume's own letter case and Unicode form while the other side's leaf stays as written, so on a case-insensitive volume the resolved comparison alone could miss what the given paths show.
- Resolving is for the comparison only. The work uses the paths as given, and a moved object's `uri` is the destination as the caller wrote it, not the resolved path.
- The check runs with or without `overwrite`, as before.
- Android picked folders (`content://`) have no symlinks. Their aliasing, one document reachable by several URIs, is handled by comparing document IDs, not by this rule.
- Not covered: two names that differ only in letter case on a case-insensitive volume, such as the iOS Simulator on a default macOS disk.

## Proof

- Harness asserts that a copy or move of a folder into its own subtree through a symlinked alias rejects `invalidArgument`, and that a moved entry's `uri` stays as written. It also asserts that a file whose parent folder cannot be read still copies, and that a folder in it still cannot be copied into its own subtree through the alias; on iOS this takes the path that opens the source itself (`example/__tests__/fileSystem/relocationHazards.harness.ts`).
- Harness checks that `file://` copy and move with `overwrite` stop at a failed parent lookup and leave the source and the existing destination intact. On iOS an unreadable destination parent rejects `permissionDenied`. On Android a symlink loop in the source's parent rejects before anything changes: the test asserts `ioError` from the lookup on API 37 and later, and below that accepts either that or `invalidPath` from the next step. Earlier runs on API 28 and 33 saw the lookup pass the loop and the next step reject `invalidPath` (`example/__tests__/fileSystem/relocationHazards.ios.harness.ts`, `example/__tests__/fileSystem/relocationHazards.android.harness.ts`).
- Harness asserts that a copy into the source's subtree rejects `invalidArgument` when the paths as given show it, however the volume spells the resolved parent (`example/__tests__/fileSystem/relocationHazards.harness.ts`).
- Untested: on Android, a parent folder the lookup cannot search. The Harness locked folder stays searchable.
- Untested: on Android, another app that swaps a subfolder for a symbolic link while a `file://` folder is removed, copied or listed. The walk checks each folder through a descriptor and then reads it again by path, so it would continue in the link's target. iOS walks by descriptor.
