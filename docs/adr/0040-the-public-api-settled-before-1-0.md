# The public API settled before 1.0

A review of the public API before 1.0 found names and shapes that would each cost a
major version once released, and they were changed (decided 2026-12-01 and 2026-12-02, before
1.0). Only prereleases shipped the old forms, and none keeps an alias:

- **`FileSystem.file(uri)` and `FileSystem.directory(uri)`.** The root's `createFile(uri)` and
  `createDirectory(uri)` only built an object, while `Directory.createFile(name)` and
  `createDirectory(name)` create on disk: one verb with opposite effects. The root now builds
  objects with `file` and `directory`, beside `entry` and `findEntry`. `Directory` keeps its
  `create*` names, because they do create.
- **`FileSystemClient`.** The root class was `FileSystemFactory`, while the other roots are
  `GalleryClient`, `NetworkClient`, `PickerClient` and `SharingClient`. "Factory" leaked the name
  of the Nitro spec, which keeps it.
- **`Sharing.openWith(file)`.** `Sharing.open` gave "open" a third meaning beside `File.open(mode)`
  and the `PickMode` `'open'`. Open with is the glossary's term and ADR-0013's name. The native
  spec method keeps `open`.
- **`bytesDone` and `filesDone`.** `ShareProgress` said `bytesCopied` and `filesCopied` where
  `ByteProgress` says `bytesDone`: one concept, two names. `ShareProgress` now extends
  `ByteProgress` and inherits `totalBytes`. A share's total is the estimate made before copying,
  and its final update sets a known total to `bytesDone`, as `ByteProgress`'s does (decided
  2026-12-02). Until then it kept the estimate, and `ShareProgress` redeclared `totalBytes` only
  to say so.
- **Creation options by kind.** `CreateOptions` mixed a file-only `overwrite` with a
  directory-only `idempotent`, and each kind silently ignored the other's flag. `File.create` takes
  `FileCreateOptions`, `Directory.create` takes `DirectoryCreateOptions`, and both extend
  `EntryCreateOptions { intermediates }`, which `FileSystemEntry.create` takes. The native spec
  keeps one `CreateOptions` struct, which is not exported.
- **`new FileSystemError(code, detail, { cause, status, resumeData })`.** The constructor took
  `cause` and a transfer object as two optional positional parameters. It now has the shape of
  `new Error(message, { cause })`; the two-argument form is unchanged.
- **`Paths` rejects `content://`, and `EntryInfo.basename` exists.** A Storage Access Framework
  document's path is its provider's opaque ID (ADR-0031), so `join`, `dirname` and `basename` gave
  wrong answers for one, with no error. Every `Paths` helper now throws `unsupportedScheme` for a
  `content://` string or entry. `EntryInfo.basename`, filled natively with the provider's display
  name for a SAF row, lets `listInfo()` rows from a picked Android folder be labelled.
- **Error codes may grow.** Minor releases may add `FileSystemErrorCode`s, so callers give every
  `switch` on a code a `default` branch, and `FILE_SYSTEM_ERROR_CODES` is for validation, not for
  exhaustive tests. Without the rule, every code added after 1.0 would be a breaking change.

Two of these are exceptions to the api-design skill's rule that public string literals are
lowercase kebab-case:

- `FileOpenMode` uses `'readwrite'`, one word with no hyphen, as the web platform's own file APIs
  spell the same mode: IndexedDB's transaction mode `'readwrite'` and the File System Access API's
  `mode: 'readwrite'`. It was `'readWrite'`, then briefly `'read-write'`. `ShareOutcome` keeps the
  kebab-case `'handed-off'`.
- Error codes stay camelCase, such as `notForeground`, because they are identifiers callers
  compare against, not values they pass. The `FileSystemErrorCode` JSDoc says so.

## Considered options

- **Keep the old names as deprecated aliases.** Only prereleases had shipped the old names, and
  an alias added now would have to stay for a whole major.
- **Keep `createFile(uri)` and explain it.** The README's Quick start needed "nothing touches the
  disk until you ask" to say why the same verb created nothing on the root.
- **`'read-write'`.** It followed the kebab-case rule (`e159296`), but no platform API spells the
  mode that way.
- **`modificationTimeMs`.** Not taken: `modificationTime` stays, in milliseconds since the epoch
  as its JSDoc says, like the web platform's `File.lastModified`.

## Consequences

- The public names and the native spec names differ in three places: the `FileSystemFactory`
  spec and its `createFile` and `createDirectory` methods, the `open` method of the `Sharing` spec,
  and the spec's `CreateOptions` struct.
- Nitrogen lists inherited fields after a struct's own, so the generated `ShareProgress` struct
  orders its fields `filesDone`, `totalFiles`, `bytesDone`, `totalBytes`. Native code builds it in
  that order or by name.
- Adding an error code is a minor change; removing or renaming one still needs a major.

## Proof

- Jest asserts that `FileSystem.file()` and `directory()` build a `File` and a `Directory`
  (`example/__tests__/unit/wrappers.test.ts`), that `FileSystemError` takes its cause, status and
  resume data in one options object (`example/__tests__/unit/FileSystemError.test.ts`), and that
  every `Paths` helper rejects a `content://` string or entry with `unsupportedScheme` while a plain
  path that only mentions `content` still works (`example/__tests__/unit/Paths.test.ts`).
- The public-API type test asserts that the root has no `createFile` or `createDirectory`, that
  each kind's `create` refuses the other kind's flag while the base takes only `intermediates`,
  that both kinds' options are accepted as `EntryCreateOptions`, and that a `ShareProgress` is a
  `ByteProgress` (`tests/types/public-api.ts`).
- Harness calls `Sharing.openWith` for its refusals, such as a missing file and a held gate
  (`example/__tests__/sharing/openWith.harness.ts`), asserts that share progress reports
  `bytesDone` and `filesDone` that never go down, and that the final update sets `totalBytes` to
  `bytesDone` when the estimate made before copying was off
  (`example/__tests__/sharing/shareProgress.harness.ts`). On Android an unknown total stays
  unknown in the final update (`example/__tests__/sharing/shareProgress.android.harness.ts`). It
  asserts that a handle opened `'readwrite'` reports that mode and reads back what it wrote
  (`example/__tests__/fileSystem/FileHandle.harness.ts`), and that `listInfo()` rows carry
  `basename`, the display name for a SAF row (`example/__tests__/fileSystem/Directory.harness.ts`,
  `example/__tests__/picker/safListing.android.harness.ts`).
- Untested: the error-code rule is a promise about later releases, kept in the
  `FileSystemErrorCode` JSDoc and the README.
