# react-native-nitro-file-manager

A file system library for React Native, built on [Nitro Modules](https://nitro.margelo.com).
`File`, `Directory`, `Paths` and `FileHandle` objects for app storage, plus the system document
picker, the share sheet, "open in another app" and the media library, all behind one
`FileSystemError` contract. Swift on iOS, Kotlin on Android, no shared C++.

[![Version](https://img.shields.io/npm/v/react-native-nitro-file-manager.svg)](https://www.npmjs.com/package/react-native-nitro-file-manager)
[![Downloads](https://img.shields.io/npm/dm/react-native-nitro-file-manager.svg)](https://www.npmjs.com/package/react-native-nitro-file-manager)
[![License](https://img.shields.io/npm/l/react-native-nitro-file-manager.svg)](https://github.com/AdrianCD101/react-native-nitro-file-manager/blob/main/LICENSE)

## Requirements

- React Native with the New Architecture enabled, which Nitro Modules requires. The library is
  developed and tested against React Native 0.88.1 and `react-native-nitro-modules` 0.37.2.
- iOS: build with Xcode 26 or later.
- iOS: the minimum iOS version of your React Native release. The pod bundles a privacy manifest
  for the file-timestamp and disk-space APIs it uses; see
  [iOS privacy manifest](#ios-privacy-manifest).
- Android: `minSdkVersion` 23. `FileSystem.publish` and `Gallery.save` need API 29 or later;
  `FileSystem.supportsPublish` and `Gallery.supportsSave` report it. The library depends on
  `androidx.activity` 1.7.0 or later for the photo picker, so apps compile against SDK 33 or later.
- `File.readableStream()` and `File.writableStream()` need a WHATWG streams polyfill; see
  [Streams](#streams).

## Installation

```bash
bun add react-native-nitro-file-manager react-native-nitro-modules
cd ios && pod install
```

Both platforms autolink; there is nothing to register by hand. The Android library manifest
contributes two non-exported `FileProvider` entries and a `<queries>` element, used by
`File.contentUri()`, `Sharing.share()` and `Sharing.openWith()`, and a disabled
`com.google.android.gms.metadata.ModuleDependencies` service that asks Google Play to install the
photo picker on Android 4.4 to 10; drop it with `tools:node="remove"` if you do not want that.
Apps that call `Gallery.save` add an iOS usage description (see [Gallery](#gallery)); apps that
use App Groups list them in Info.plist (see [iOS shared containers](#ios-shared-containers)).

## Overview

| Export                                       | What it is                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `FileSystem`                                 | Storage locations, disk space, and the only factory for `File` and `Directory` objects.                    |
| `File`, `Directory`, `FileSystemEntry`       | Locations that may or may not exist yet: metadata, create, read, write, copy, move, rename, remove, watch. |
| `FileHandle`                                 | Synchronous, chunked byte access returned by `File.open()`.                                                |
| `Paths`                                      | Pure POSIX-style helpers for paths and URIs.                                                               |
| `Picker`                                     | System choosers: pick files, directories, photos and videos, export a copy, keep access across launches.   |
| `Sharing`                                    | The system share sheet and "open in another app".                                                          |
| `Gallery`                                    | Save images and videos to the media library.                                                               |
| `Network`                                    | Download a URL into a file and upload a file to a URL, also in the background, over plain HTTP.            |
| `FileSystemError`, `FILE_SYSTEM_ERROR_CODES` | The one error type every operation throws or rejects with, and its codes.                                  |

Three rules hold everywhere:

- **Synchronous for metadata, asynchronous for content.** Constructing objects, reading `exists`,
  `size`, `type` and `modificationTime`, `create()`, `info()`, `touch()`, `open()` and every
  `FileHandle` byte operation are synchronous. Anything that scales with contents returns a
  Promise and runs off the JS thread: reads, writes, hashing, `list()`, `listInfo()`,
  `getSize()`, `copy`, `move` and `remove`. `rename` is a Promise too. Pickers, sharing, the
  gallery and network transfers are asynchronous.
- **Bytes are `ArrayBuffer`s**, not base64 strings or number arrays. `bytes()` and
  `FileHandle.readBytes()` return one; wrap a result in `new Uint8Array(buffer)` to inspect it.
  `writeBytes()` and stream writers take an `ArrayBuffer` or a view such as `Uint8Array`, and write
  only the bytes inside a view: a view over a whole `ArrayBuffer` is passed without a copy, and
  any other view is copied first. Leave the bytes unchanged until the write settles.
- **One error type.** Synchronous methods throw a `FileSystemError`; promises reject with one.
  Branch on `error.code`; see [Errors](#errors).

Network transfers move one file's bytes between a local file and one URL; see [Network](#network).

## Quick start

```ts
import { FileSystem, Paths } from "react-native-nitro-file-manager";

// Objects are handles to a location; nothing touches the disk until you ask.
const notes = FileSystem.directory(Paths.join(FileSystem.documentDirectory, "notes/"));
if (!notes.exists) notes.create({ intermediates: true });

const today = FileSystem.file(Paths.join(notes, "today.md"));
await today.writeText("# Today\n"); // creates the file; the parent must exist
await today.writeText("- ship 1.0\n", { append: true });

console.log(today.exists, today.size); // true 19
console.log(await today.text());

for (const entry of await notes.list()) {
  if (entry.isDirectory) continue;
  console.log(entry.basename, entry.info().modificationTime);
}

const archive = FileSystem.directory(Paths.join(FileSystem.cacheDirectory, "archive/"));
if (!archive.exists) archive.create();
await today.copy(archive); // archive/today.md; today.uri is unchanged
await today.rename("yesterday.md"); // today.uri now ends in notes/yesterday.md
await today.move(archive, { overwrite: true }); // archive/yesterday.md; today.uri updated
await archive.remove(); // recursive
```

## Storage locations

Directory URIs on `FileSystem` end in `/`. Individual platform-specific locations are
`undefined` where they do not apply; `externalFilesDirectories` returns an empty array.

| Property                                                                                       | iOS                                                                                                | Android                                                                                         |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `cacheDirectory`                                                                               | App cache directory. The OS may remove its contents.                                               | App cache directory. The OS may remove its contents.                                            |
| `documentDirectory`                                                                            | App document directory for persistent app-owned files.                                             | App files directory for persistent app-owned files.                                             |
| `noBackupDirectory`                                                                            | `Library/NoBackup/`, created and flagged on first access.                                          | The no-backup files directory.                                                                  |
| `bundleDirectory`                                                                              | The read-only app bundle.                                                                          | `asset:///`, the read-only APK assets.                                                          |
| `libraryDirectory`                                                                             | App Library directory.                                                                             | `undefined`                                                                                     |
| `externalCacheDirectory`, `externalFilesDirectory`                                             | `undefined`                                                                                        | App-specific external storage, or `undefined` when unavailable. No permission needed.           |
| `externalFilesDirectories`                                                                     | `[]`                                                                                               | App-specific external-files URIs across available volumes, primary first. No permission needed. |
| `downloadDirectory`, `dcimDirectory`, `picturesDirectory`, `moviesDirectory`, `musicDirectory` | `undefined`                                                                                        | Public media directories, or `undefined`. Locations only; no write access is granted.           |
| `appleSharedContainers`                                                                        | App group identifier to shared container URI; see [iOS shared containers](#ios-shared-containers). | `{}`                                                                                            |

`getTotalDiskSpace()` and `getAvailableDiskSpace()` return bytes for the volume holding app
data, synchronously, and throw when the platform cannot report them. Available space is not a
reservation or a write guarantee.

```ts
import { FileSystem } from "react-native-nitro-file-manager";

const cacheUri = FileSystem.cacheDirectory;
try {
  const availableBytes = FileSystem.getAvailableDiskSpace();
  console.log(cacheUri, availableBytes);
} catch (error) {
  console.error("Unable to query disk space", error);
}
```

## Files

`FileSystem.file(uri)` returns a `File` for a location that may not exist yet.
`FileSystem.entry(uri)` stats an existing location and returns a `File` or a `Directory`.
`FileSystem.findEntry(uri)` returns the same objects, or `undefined` when the entry or a parent
is missing. Invalid URIs, denied access, and unsupported entry kinds still throw.
Metadata is live: `exists`, `size`, `type`, `modificationTime`, `basename`,
`parentUri` and `uri` read the current state on each access, and `info()` returns the same fields
as a plain snapshot.

```ts
const file = FileSystem.file(`${FileSystem.documentDirectory}settings.json`);

await file.writeText(JSON.stringify(settings)); // creates the file when its parent exists
await file.writeBase64(encoded); // decodes first; malformed base64 rejects `invalidArgument`
await file.writeBytes(buffer, { append: true }); // an ArrayBuffer or a view, unchanged until settled

const text = await file.text(); // strict UTF-8; invalid bytes reject `ioError`
const base64 = await file.base64();
const bytes = await file.bytes(); // ArrayBuffer
```

- Writes replace the contents unless `{ append: true }` is passed. They create a missing file when
  its parent directory exists and never create parents: call `create({ intermediates: true })`
  on the file, or create the directory, first. Writes are not atomic replacements and may leave
  partial contents on failure.
- `create(options?)` makes an empty file synchronously and takes `FileCreateOptions`. An
  existing file throws `alreadyExists` unless `{ overwrite: true }` truncates it; an entry of the
  other kind at the location always throws.
- Whole-file reads allocate a result the size of the file. For large files use a
  [file handle](#file-handles) or a [stream](#streams).
- `type` is the MIME type from the extension or the storage provider, or `undefined` when unknown.
  A picker-imported copy keeps its source MIME snapshot until it is moved or renamed.
- There is no creation time: Android cannot read one, so neither platform reports it.
  `touch()` keeps whole seconds on Android.
- Await each mutation before starting another operation on the same location, including through
  another object for the same URI.

### Hashing

`await file.hash(algorithm, options?)` returns a lowercase hexadecimal digest. Algorithms are `'md5'`,
`'sha1'`, `'sha256'` and `'sha512'`; MD5 and SHA-1 are for compatibility checks, not security.
Hashing reads the file in chunks rather than loading it whole; the Harness suite covers 100 MiB
files.

Pass `{ signal: controller.signal }` to cancel a hash. It stops soon, at the next step
(each 64 KiB chunk), and rejects with `cancelled` after its resources close. An already-aborted
signal reads nothing; aborting after the digest finishes leaves the result unchanged.

Pass `onProgress` to follow a long hash. It receives a `ByteProgress`: `bytesDone`, the bytes read
so far, and `totalBytes`, the file's size when the hash started. `totalBytes` is `undefined` when
the size is unknown, such as some provider files and compressed Android assets, so show an
indeterminate bar then. Updates arrive about every 100 ms, the same rhythm as `share()` progress,
plus one final update when the hash succeeds; there `bytesDone` equals `totalBytes` when the total
is known. No update arrives after the promise settles, whether it resolved, was cancelled or failed,
so a cancelled or failed hash never sends that final update.

```ts
const digest = await file.hash("sha256", {
  signal: controller.signal,
  onProgress: ({ bytesDone, totalBytes }) => {
    setPercent(totalBytes ? (bytesDone / totalBytes) * 100 : undefined);
  },
});
```

### File handles

`file.open(mode?)` returns a `FileHandle` for incremental, synchronous byte access. Modes are
`'read'` (the default), `'write'`, `'readwrite'`, `'append'` and `'truncate'`. Opening never
creates a file, so a missing file throws `notFound`. `truncate` clears existing contents on
open and permits writes starting at byte zero; reading throws `permissionDenied`. The first
three modes preserve existing contents and start at byte zero. `append` preserves contents,
starts at the end and every write lands there regardless of `seek`, like POSIX `O_APPEND`.

```ts
const handle = file.open("read");
try {
  const size = handle.getSize();
  while (handle.getOffset() < size) {
    const chunk = new Uint8Array(handle.readBytes(64 * 1024));
    consume(chunk);
  }
} finally {
  handle.close();
}
```

- Byte operations are synchronous and bounded by their arguments. Read and write in chunks to keep
  the JS thread responsive. `readBytes(length)` returns a shorter buffer near the end of the file
  and an empty one at or past it.
- `getOffset()`, `seek(offset)` and `getSize()` are methods rather than properties because they
  can fail. `isOpen` and `mode` stay readable after `close()`. Seeking past the end is allowed; a
  later write extends the file.
- `truncate(size)` sets the file length in place: bytes past `size` are dropped, and growing the
  file adds zeros. The offset stays where it is unless it is past `size`, in which case it moves to
  `size`; in `append` mode the next write still lands at the new end. It needs write access, so a
  `read` handle throws `permissionDenied`, and `size` follows the same rules as `seek`. Use it to
  preallocate a file before random-access writes or to cut a log back to a known-good length. The
  `'truncate'` mode differs: it only empties the file, once, when the handle opens.
- Always `close()` in a `finally` block. Repeated calls are safe. Operations on a closed handle
  throw `handleClosed`; reading a write-only handle or writing a read-only one throws
  `permissionDenied`. Garbage collection releases a forgotten handle eventually, as a safety net
  only.
- `content://` documents need a provider that serves seekable descriptors; `readableStream()`
  reads the rest. `asset://` files are read-only.

### Streams

`File.readableStream()` and `File.writableStream(options?)` return WHATWG streams
over a `FileHandle`. React Native ships neither `ReadableStream` nor
`WritableStream`, so install a polyfill and import it once at startup before the
first stream is created; without one the methods throw a `FileSystemError` with
code `unknown` that names the missing constructor.

```sh
bun add web-streams-polyfill
```

```ts
import "web-streams-polyfill/polyfill";
```

```ts
const source = FileSystem.file(`${FileSystem.documentDirectory}video.mp4`);
const copy = FileSystem.file(`${FileSystem.cacheDirectory}video.mp4`);
await source.readableStream().pipeTo(copy.writableStream());
```

- `readableStream()` opens the file for reading immediately, so a missing file
  throws `notFound` from the call itself. A default reader receives `Uint8Array`
  chunks of up to 64 KiB; a BYOB reader fills its own buffers. The handle closes at
  end of file, on `cancel`, and when a read fails. On Android it also reads a
  `content://` document the provider streams through a pipe, which `open()` rejects
  because it cannot seek.
- `writableStream(options?)` accepts `ArrayBuffer` chunks and views such as
  `Uint8Array`. Starting the stream behaves like `writeBytes`: it creates a missing
  file when the parent exists and truncates existing contents unless
  `{ append: true }` is passed, before the first chunk is written. Failures error
  the stream, so the writer's `write`, `close`, and `closed` promises reject with a
  `FileSystemError`. `close` and `abort` release the file.

### Content URIs and housekeeping

Three small operations round out the entry classes. None is a no-op on either platform;
where the platforms differ, the notes below say how.

```ts
// Large files the app can download again belong where backups never reach
const model = FileSystem.file(`${FileSystem.noBackupDirectory}model.gguf`);

model.touch(); // bump the modification time to now
model.touch(Date.UTC(2026, 0, 1)); // or to a specific instant

// Hand a file to another app
const uri = photo.contentUri();
// Android: content://<applicationId>.nitrofilemanager.fileprovider/... ; iOS: the file:// URI
```

- `FileSystem.noBackupDirectory` is an app-private directory excluded from device and
  cloud backups: Android's no-backup files directory, and on iOS `Library/NoBackup/`,
  created and flagged on first access.
- `touch(modificationTime?)` sets an existing entry's modification time, in
  milliseconds since the epoch, or to now. Android keeps whole seconds. `invalidArgument`
  for a time that is not finite, before 1970 or past the latest `Date`; `notFound`
  when nothing is there; `unsupportedScheme` for `content://` and `asset://`.
- `File.contentUri()` returns a URI another app can open. On Android a `file://` file is
  served by this library's FileProvider; add `FLAG_GRANT_READ_URI_PERMISSION` to the
  Intent you send it with. Only files in the app's files, cache, external files and
  external cache directories (`documentDirectory`, `cacheDirectory`,
  `externalFilesDirectory` and `externalCacheDirectory`) can be handed over. Elsewhere,
  `noBackupDirectory` and secondary volumes from `externalFilesDirectories` included, it
  throws `invalidArgument`. `Sharing.share()` still works there, because it copies first.
  A `content://` file is returned unchanged; `asset://` throws `unsupportedScheme`. On
  iOS the file URI itself is returned for any file, which share sheets accept.

## Directories

`FileSystem.directory(uri)` returns a `Directory` for a location that may not exist yet.
Directory URIs end in `/` for `file://` and `asset://`; a Storage Access Framework tree keeps its
`content://` document URI.

```ts
const reports = FileSystem.directory(`${FileSystem.documentDirectory}reports/`);
reports.create({ intermediates: true, idempotent: true });

const q3 = reports.createFile("q3.csv"); // empty child, synchronous; an existing child throws
const drafts = reports.createDirectory("drafts");

for (const child of await reports.list()) {
  console.log(child.isDirectory ? "dir " : "file", child.basename); // File | Directory
}

const backup = FileSystem.directory(`${FileSystem.cacheDirectory}backup/`);
await drafts.copy(backup); // backup/ is the copy when absent, backup/drafts/ when backup/ exists
await q3.move(drafts); // drafts/q3.csv; q3.uri updated
await reports.remove({ idempotent: true }); // recursive; resolves even if already gone
```

- `list()` returns the immediate children as `File` and `Directory` objects: regular files and
  directories including dotfiles, no symlinks or special files, no recursion and no ordering
  guarantee. Narrow with `isDirectory` or `instanceof`; both work on the Jest mock's entries too.
  Children share one native listing, so
  large directories do not allocate a bridge object per child.
- `list({ signal })`, `listInfo({ signal })` and `getSize({ signal })` accept an `AbortSignal`,
  including for listed children and Android picked folders. Each stops soon, at the next folder
  entry; `getSize` also stops at the next 64 KiB chunk of a file whose size it has to count. A
  stop rejects `cancelled` after native resources close, and a stopped `list()` releases the
  children it had built. An already-aborted signal does no work; aborting after the call
  resolves changes nothing. One slow system step, such as reading the names in a huge folder,
  can delay the stop. On Android, a picked folder's children query is made with the request's
  cancellation signal; whether that interrupts a slow provider depends on the provider.
- `createFile(name, mimeType?)` and `createDirectory(name)` take a single path component and
  create the child synchronously; an existing child throws `alreadyExists`. The MIME hint is
  recorded by backends that keep one, such as Storage Access Framework trees, and ignored for
  `file://`. SAF creation sends an explicit hint to the provider before filename inference.
  When omitted, it uses the extension or falls back to `application/octet-stream`.
  The provider must use the requested name exactly; a provider-added extension is rejected
  with `alreadyExists` and the created document is removed. A name check the provider does not
  answer throws the failed query's code, or `ioError` when the provider gives no name, and also
  removes the document. If the document cannot be removed, the message names it.
- `create(options?)` takes `DirectoryCreateOptions`. On an existing directory it throws
  `alreadyExists` unless `{ idempotent: true }` succeeds without changing its contents.
  `{ intermediates: true }` creates missing parents and can be combined with `idempotent`.
- `copy(to)` and `move(to)` take a `File` or `Directory`. An existing destination directory
  receives a child named after the source; otherwise `to` is the exact destination. Conflicts
  reject `alreadyExists` unless `{ overwrite: true }` replaces a same-kind destination. `move`
  updates the moved object's `uri`; a move between storage backends is copy then delete and is
  not atomic. `rename(newName)` stays in the current parent and never overwrites.
- A `copy` or `move` whose destination is the source, lies inside it, or holds it rejects
  `invalidArgument` before anything is written or removed, with or without `overwrite`. In
  Android picked folders this compares document IDs, so the source reached through another
  tree or as a bare document URI still counts as the source. On Android 9 and earlier, a bare
  document URI moved or copied onto the folder that holds it rejects as any folder in its way
  does instead: `alreadyExists`, or `isADirectory` with `overwrite`. So does one whose `to` is
  a `File` naming that folder, or whose provider cannot say what the folder holds. For
  `file://` it resolves each side's symlinked parent folders first, so the source reached
  through an alias such as `/var` for `/private/var` still counts; the moved object's `uri`
  stays as written.
- `copy(to, { signal })` accepts an `AbortSignal`, including for listed children and Android
  picked locations. It stops soon, at the next 64 KiB chunk or folder entry. Except for the
  Android in-place overwrite exceptions described below, a stopped or failed copy removes its partial file or tree before rejecting, so a retry can start
  immediately. A stop rejects `cancelled`; cleanup failures are included in the message
  while preserving the original error code. Aborting a completed copy changes nothing.
- `copy(to, { overwrite: true })` to a `file://` destination or Android picked folder stages
  a complete copy under a hidden, unique `.nfm-copy-` name in the destination's folder, then swaps it into place.
  This applies with or without a signal: cancellation or failure before the swap preserves
  the old file or tree and removes staging before rejecting. Once the swap starts, cancellation
  has no effect. Folder overwrites replace the whole tree, including removing old children.
  The device needs room for both copies at once. The destination becomes a new file, so
  watchers and open handles see a replacement rather than writes to the old file.
  Attributes set on the old file are lost, including POSIX permissions on both platforms
  and iOS `isExcludedFromBackup` and file protection class. Reapply any required attributes
  to the replacement after the copy completes.
  In Android picked folders, the temporary document is visible while copying. Providers
  cannot rename over an existing document, so the swap removes the old document and then
  renames the temporary one. Cancellation has no effect during that gap; a provider failure
  during the swap can leave the old document removed. The completed new copy is retained
  under its temporary or provider-assigned name, which is included in the error message.
  Before committing, the library checks whether the staged document supports rename and
  the existing document supports deletion. If either capability is missing, it removes
  staging and uses the provider's previous overwrite behavior. Files are overwritten in
  place, just like a single document picked on Android, which has no folder for staging:
  cancellation or failure leaves it holding part of the new copy, without deleting
  the document. Android provider sources receive a cancellation signal so a stop can
  interrupt a cloud document that is still downloading.
  A crash can leave a temporary copy behind; failed removal of a moved-aside old tree can
  also leave one behind after a successful copy. Nothing sweeps these leftovers.
- `copy(to, { onProgress })` reports a `ByteProgress`, as `hash` does (see [Hashing](#hashing)):
  `bytesDone` is the bytes written so far. For a file, `totalBytes` is its size when the copy
  opened it. A folder copy first walks the source tree, the same walk `getSize()` makes, so its
  first update already carries the total. The walk lists every folder before the first byte is
  copied, and a signal stops it like the rest of the copy; without `onProgress` there is no walk.
  `totalBytes` is `undefined` when any size is unknown, such as a provider document served
  without a size or a folder holding a compressed Android asset. On Android, a file whose size
  cannot be read during the walk, such as one a picked folder's provider fails to describe, also
  leaves it `undefined` rather than failing the copy. An overwrite counts the bytes
  written to its temporary copy. When an Android picked folder falls back to overwriting in
  place after writing its temporary copy, the rewrite is not counted again. Updates arrive about every 100 ms, plus
  one final update when the copy succeeds, where `bytesDone` equals `totalBytes` when the total
  is known. No update arrives after the promise settles. Listed children take the same options.

  ```ts
  await folder.copy(backup, {
    signal: controller.signal,
    onProgress: ({ bytesDone, totalBytes }) => {
      setPercent(totalBytes ? (bytesDone / totalBytes) * 100 : undefined);
    },
  });
  ```

- `move(to, { signal, onProgress })` takes the same options as `copy`, including for listed
  children. A move within one volume, or within one folder of an Android picked tree, is a single rename:
  a signal stops it only before the rename starts, and it reports no progress. Any other move,
  between volumes or between storage backends such as `file://` and an Android picked folder,
  copies first, with the stop, cleanup, overwrite swap and progress of `copy`. A stop during
  that copy rejects `cancelled` after cleanup and leaves the source and the object's `uri` as
  they were. Once the copy is complete the move commits: removing the source cannot be stopped,
  and if it fails, the move rejects and the completed copy stays at the destination. The final
  progress update arrives after the source is removed. The object's `uri` changes only when
  the move succeeds.
- `remove()` is recursive and rejects `notFound` for a missing entry unless `{ idempotent: true }`.
- `info()` on a directory has no `size` or `type`; use `getSize()` for a recursive byte total.

### Listing metadata

`await directory.listInfo()` returns an `EntryInfo[]`: one metadata snapshot per immediate
child in a single native call. Use it when displaying metadata for a whole directory.
Use `list()` when you need `File` and `Directory` objects to operate on the children.

```ts
import { FileSystem } from "react-native-nitro-file-manager";

const directory = FileSystem.directory(FileSystem.documentDirectory);
const rows = await directory.listInfo();
for (const row of rows) {
  console.log(row.basename, row.isDirectory ? "directory" : (row.type ?? "unknown type"), row.size);
}
```

- `row.basename` is the name to show: the same as the child's `basename`, which for an Android
  picked folder is the provider's display name rather than anything in the `content://` URI.
  It is a name, not a path: a provider can call a document `../x`. Do not join it onto a folder
  URI yourself; `copy`, `move`, `createFile` and `createDirectory` reject such a name.

- Enumeration is shallow and has no ordering guarantee. It uses the same selection rules
  as `list()`: regular files and directories, including dotfiles, but no symlinks or special files.
- `list()` children share native listing storage, so large listings do not allocate a JNI
  bridge object for every child on Android. Keeping one child retains that listing's storage
  and access holders. Metadata remains live; `listInfo()` returns independent value snapshots.
- Every returned row has `exists: true`. An empty directory returns `[]`; a missing one rejects
  with `notFound`, a file at the location with `notADirectory`, and denied access with `permissionDenied`.
- Pass `{ signal }` to stop a long listing; see [Directories](#directories).
- `size` is file-content bytes: zero for an empty file, undefined for an unknown length or a
  directory. No recursive totals are computed. Times are milliseconds since the Unix epoch;
  unavailable times remain undefined.
- `type` is the known MIME type, absent for directories. Provider MIME takes precedence over
  filename inference, including a provider-reported generic MIME type. File contents are not sniffed.
  `file.info().type` also exposes MIME, including imported-file provenance and filename inference
  for a missing file. Listing an imported copy later uses ordinary filesystem metadata, as `list()` does.
- Rows are independent snapshots, not live entries or an atomic view of a changing directory.
  Await your mutations before listing. File/asset directory URIs end in `/`; SAF URIs retain their
  document spelling. Duplicate SAF display names retain distinct document IDs in both listing paths.

The work runs off the JS thread and scales with the number of children. Local entries require
per-child stat work; SAF reads child metadata from one cursor, in addition to directory validation.
Missing SAF lengths stay undefined without opening the documents. Compressed Android assets may
require byte counting to match their existing `info()` size behavior.

Keep a picked/restored directory alive while using its children's URIs: snapshot strings do not
retain access grants. The same API works on that directory:

```ts
import { Picker } from "react-native-nitro-file-manager";

const picked = await Picker.pickDirectory();
if (picked !== undefined) {
  console.log(await picked.listInfo());
}
```

### Directory size

`await directory.getSize()` returns the sum of file-content bytes in the directory
and all its descendants, with the same contract on iOS and Android. An empty tree
returns `0`. This is a logical byte total, not allocated disk space: directory
metadata is excluded, and each file entry counts separately even if entries share
the same underlying data. Symlinks and other entries excluded by `list()` are not
counted.

```ts
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";

const cache = FileSystem.directory(FileSystem.cacheDirectory);
try {
  const bytes = await cache.getSize();
  console.log(`Cache: ${bytes / (1024 * 1024)} MiB`);
} catch (error) {
  if (error instanceof FileSystemError && error.code === "notFound") {
    console.log("The directory or one of its files disappeared while measuring.");
  } else {
    throw error;
  }
}
```

The same method works on picked directories:

```ts
import { Picker } from "react-native-nitro-file-manager";

const directory = await Picker.pickDirectory();
if (directory) {
  const bytes = await directory.getSize();
  console.log(`Selected folder: ${bytes} bytes`);
}
```

The traversal runs off the JS thread. Providers that omit file lengths require
streaming reads to count bytes, which can fetch remote content. Await your own
mutations before measuring; external changes can affect the result during the
walk, which is not an atomic snapshot. Totals above `Number.MAX_SAFE_INTEGER`
reject with `ioError`. The bounded `directory.info()` call still omits `size`.

Pass `{ signal: controller.signal }` to stop measuring, for example when the user leaves the
screen. The walk stops soon, at the next entry or counted 64 KiB chunk, and rejects with
`cancelled`; no partial total is returned.

## Watching

`file.watch(listener, options?)` and `directory.watch(listener, options?)` observe
one entry and return a `WatchSubscription`. A watched file reports `modified`, and
`deleted` or `renamed` when it goes away. A watched directory reports `created` and
`deleted` for its immediate children and `modified` for itself when it changed
without a child appearing or vanishing. Subdirectories are not watched recursively.
Each event carries a `target` that is a `File` or `Directory`; for `renamed`, it is
the location before the move.

```ts
import { FileSystem } from "react-native-nitro-file-manager";

const inbox = FileSystem.directory(`${FileSystem.documentDirectory}inbox/`);
const subscription = inbox.watch(
  (event) => {
    if (event.type === "created" && !event.target.isDirectory) {
      void importFile(event.target);
    }
  },
  { debounceMs: 250, events: ["created"] },
);

// Later:
subscription.remove();
```

Rapid changes to one entry within `debounceMs` (default 100) are coalesced into
one event; `0` delivers every change immediately. `events` limits which types are
delivered. When the watched entry itself is deleted or moved, the listener receives
that event and the subscription ends: `isActive` turns `false` and later `remove()`
calls do nothing. Filtering never keeps a watcher alive past that point.

Hold the subscription for as long as events should arrive. Nothing but your reference
keeps the watcher alive, so a subscription that is garbage collected stops on its own;
`remove()` is the deliberate way to stop and releases the native resources at once.

Two behaviours are platform-specific. Android reports `modified` for a child whose
contents changed; iOS does not observe child contents from a directory watch. Android
pairs a move inside the watched directory into one `renamed` event with `newTarget`;
iOS reports it as `deleted` then `created`. Only `file://` entries can be watched:
`watch()` throws `unsupportedScheme` for `content://` and `asset://`, `notFound` for
a missing entry, and `permissionDenied` when it cannot be read.

## Paths

`Paths` holds pure string helpers with POSIX semantics: `join`, `dirname`,
`basename`, `extname`, `parse`, `normalize`, `relative`, and `isAbsolute`. Each
accepts a plain path, a `file://` or `asset://` URI, or a `File` / `Directory`. Storage
locations and disk space stay on `FileSystem`.

```ts
import { FileSystem, Paths } from "react-native-nitro-file-manager";

const uri = Paths.join(FileSystem.documentDirectory, "reports", "q3 2026.pdf");
// 'file:///.../Documents/reports/q3%202026.pdf'
Paths.basename(uri); // 'q3 2026.pdf'
Paths.extname(uri); // '.pdf'
Paths.dirname(uri); // 'file:///.../Documents/reports/'
```

For a URI the helpers work on its path portion and keep the spelling of existing
percent escapes. Segments passed
to `join` are plain names and are encoded the way the library spells `uri`, so the
result equals the `uri` of the entry created from it. `dirname` of a URI ends in
`/` and equals `parentUri`. `basename`, `extname`, `parse`, and `relative` return
decoded names. `relative` requires two plain paths or two URIs with the same
scheme and authority and throws `invalidArgument` otherwise. React Native's
built-in `URL` is not used.

Every helper throws `unsupportedScheme` for a `content://` URI, given as a string or as an
entry. Its path is the provider's document ID, not a path: the name is the provider's display
name and a child's URI is the provider's to make. Use the entry's `basename` and `parentUri`,
`Directory.createFile` and `createDirectory` for a new child, and `listInfo()` rows' `basename`
to label a listing.

## Errors

Every failure is a `FileSystemError`. Synchronous methods throw it and
promise-returning methods reject with it. Its `code` is a `FileSystemErrorCode`
and its message is `"<code>: <detail>"`; the platform error, when there was one,
is the `cause`.

```ts
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";

const file = FileSystem.file(`${FileSystem.documentDirectory}settings.json`);
try {
  return JSON.parse(await file.text());
} catch (error) {
  if (error instanceof FileSystemError && error.code === "notFound") {
    return {};
  }
  throw error;
}
```

`FileSystem.entry` and `Directory.list` return `File | Directory`. Narrow with
`isDirectory`, which is typed `false` on `File` and `true` on `Directory`, or with `instanceof`,
which the Jest mock's entries pass too. A URI or entry name containing NUL is rejected with `invalidPath`
before it reaches native code on either platform.

| Code                | Meaning                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `notFound`          | The entry, or a parent it needs, does not exist.                                                                                       |
| `alreadyExists`     | Creation or relocation would replace an entry without `overwrite`.                                                                     |
| `permissionDenied`  | The location is read-only, the platform refused access, or a handle was opened without the needed mode.                                |
| `notADirectory`     | A `Directory` operation found a file at the location.                                                                                  |
| `isADirectory`      | A `File` operation found a directory at the location.                                                                                  |
| `directoryNotEmpty` | A folder being removed gained a child meanwhile, such as during `remove()` or an overwriting `move`.                                   |
| `unsupportedScheme` | The URI scheme, or the requested object kind for it, is not supported (for example watching `content://`).                             |
| `invalidPath`       | A malformed URI or an invalid entry name, including one containing NUL.                                                                |
| `invalidArgument`   | A bad option or argument: an out-of-range offset or length, malformed base64, a foreign object.                                        |
| `handleClosed`      | A byte operation on a closed `FileHandle`.                                                                                             |
| `ioError`           | The operation started but the platform reported a failure, including invalid UTF-8 and undecodable media.                              |
| `cancelled`         | An `AbortSignal` cancelled the operation. Normal chooser dismissal resolves instead.                                                   |
| `noHandler`         | No installed app can open the file passed to `Sharing.openWith`.                                                                       |
| `httpError`         | A download got a reply outside 2xx. `error.status` holds the status.                                                                   |
| `networkError`      | A transfer could not reach the server, or the connection failed mid-transfer.                                                          |
| `unsupported`       | This device cannot do it, such as a background download or upload below Android 14, or a publish or gallery save below Android API 29. |
| `busy`              | Another chooser, share or open-with session holds the presentation gate. Retry once it settles.                                        |
| `notForeground`     | Your app is not the foreground app. Retry once `AppState` is `active`.                                                                 |
| `unknown`           | The failure carried no recognizable code, such as a missing streams polyfill.                                                          |

Minor releases may add codes, so give every `switch` on `error.code` a `default` branch, and
compare codes rather than messages. `FILE_SYSTEM_ERROR_CODES` lists every code this release
can report, in a stable order, for validation.
A failed transfer may also set `error.status` (the HTTP status of an `httpError`) and
`error.resumeData` (see [Resumable downloads](#resumable-downloads)); both are `undefined`
otherwise.

## Publish

Use `FileSystem.publish` to put a copy in the system file browser without a chooser:

```ts
const saved = await FileSystem.publish(report, {
  name: "Invoice.pdf",
  folder: "MyApp",
  signal: controller.signal,
});
console.log(`Saved as ${saved.basename}`);
```

The source stays unchanged. The result is a `File` you can read, share, or remove.
`name` defaults to the source basename; `folder` is one level below the destination.
Both must be single path segments, `name` at most 231 UTF-8 bytes and `folder` at most 255.
`name` has the lower limit because Android first writes the copy under a pending name
that needs 24 more bytes. Name clashes receive
`Invoice (1).pdf`, then `Invoice (2).pdf`, preserving the extension. Cancelled and
failed copies are removed; copying streams rather than loading the whole file.
Any readable file works, including bundled files and Android `content://` sources.
Directories reject `isADirectory`; missing files reject `notFound`; invalid names
or folders reject `invalidPath`.

On **Android API 29+**, copies appear in Downloads, including Files by Google.
No storage permission is requested. The returned `File` uses the row's `content://`
URI. The copy keeps the name you pass even when its extension does not match the source,
and its `type` follows that extension: `application/octet-stream` when the extension is
missing or unknown.
The copy survives uninstall. API 28 and lower reject `unsupported` without
a permission prompt; `FileSystem.supportsPublish` is `false` there and `true` everywhere else.

On **iOS**, copies appear under **On My iPhone → your app** in Files. Set both keys
in the host app's Info.plist:

```xml
<key>UIFileSharingEnabled</key>
<true/>
<key>LSSupportsOpeningDocumentsInPlace</key>
<true/>
```

Without either key, Publish rejects `permissionDenied`, naming the missing key,
before writing anything. The returned `File` uses a `file://` URL in Documents.
The copy is removed when the app is uninstalled. If the source is an iCloud file
that is not downloaded yet, an abort takes effect only once the download finishes;
Publish then rejects `cancelled` and leaves no copy.

Publish chooses the destination without a prompt. **Export** (`Picker.exportFile`)
shows a chooser and lets the user choose the destination.

## Pickers

`Picker` is a second root beside `FileSystem`: the system document
chooser, and the system photo picker for the media library (see
[Photos and videos](#photos-and-videos)). `Picker.pickFile(options?)` resolves with a `File` or `undefined` when the
chooser is dismissed, `Picker.pickFiles(options?)` resolves with a `File[]` that is
empty on dismissal, and `Picker.pickDirectory(options?)` resolves with a `Directory`
or `undefined`. Dismissal is a normal outcome, not an error.

```ts
import { Picker } from "react-native-nitro-file-manager";

const report = await Picker.pickFile({ types: ["application/pdf", "image/*"] });
if (report !== undefined) {
  await upload(await report.bytes());
}

const folder = await Picker.pickDirectory();
if (folder !== undefined) {
  for (const entry of await folder.list()) console.log(entry.basename);
}
```

### Copies, originals, and MIME filters

- `mode: 'copy'` (the default) imports files into app-owned cache locations on
  **both iOS and Android**, returning ordinary `file://` entries. Safe source
  basenames are preserved; duplicate names get separate private parent folders so
  neither another selected file nor an earlier import is overwritten. Provider
  names are never trusted as paths.
- `mode: 'open'` returns the originals, so edits reach the source documents when
  the provider permits writes. Directories always open in place: security-scoped
  locations on iOS and Storage Access Framework trees on Android. Access is managed
  automatically for the live entries and their children. Picking acquires access
  for the current workflow; use `persist` for access across launches.
- `types` accepts MIME filters such as `application/pdf` or `image/*`. Omitted
  `types` and `types: []` allow any file. Malformed or unsupported filters reject
  `invalidArgument` **before UI**, even alongside a valid filter; they never
  silently broaden the selection.
- With an active filter, every selected file must have a known, specific matching
  MIME type from source/provider/OS metadata. Unknown, generic (for example
  `application/octet-stream` or a wildcard), and mismatching types reject
  `invalidArgument` in both copy and open modes. Validation never sniffs file
  contents and is not a guarantee that the bytes are a valid instance of the format.
- `initialDirectory` is a best-effort starting-location hint. On Android, use a
  previously picked directory or a `Directory` made from `FileSystem.downloadDirectory`,
  `dcimDirectory`, `picturesDirectory`, `moviesDirectory` or `musicDirectory`.
  The chooser may ignore the hint; it does not grant access to that folder.

```ts
const pictures = FileSystem.picturesDirectory;
const file = await Picker.pickFile({
  initialDirectory: pictures === undefined ? undefined : FileSystem.directory(pictures),
  types: ["image/*"],
});
```

`pickFiles({ mode: 'copy' })` publishes all imported files together. If any selection
or import fails, the request rejects without returning files and attempts cleanup
of every output it owns, never the originals. Provider reads and copying run off
the JS and main/UI threads. Pass `onImportStart(count)` to `pickFile` or `pickFiles`
to be notified once after the chooser closes with a selection and before the first
copy starts (for example, to show an importing indicator or start an abort timer);
it never fires on dismissal or with `mode: 'open'`.

The returned copy's `File.type` retains its source MIME metadata, including an
explicitly unknown or generic type. This matters for extensionless documents or
misleading filename extensions. That native metadata snapshot survives reads and
writes but is cleared by a successful move or rename. Entries reconstructed from
a URI, directory listing, or saved registration use ordinary local type inference.

Successful copies belong to your app: remove them with `await file.remove()` when
finished, or move them to durable app storage if needed. The library does not evict
successful copies by age. The OS can still clear cache contents. Once you remove or
move a copy, a later import removes the empty private folder it lived in; you never
remove folders yourself, and folders that still hold files are kept. A removed copy's
location is not reusable: once its folder is swept, writing to that path rejects
`notFound`, because whole-file writes never create parent folders. Failed or abandoned
imports use a separate library-owned staging area; cleanup is retried on a later
import without sweeping active requests or successful copies. If cleanup also
fails, the original import error remains the rejection.

### Photos and videos

`Picker.pickMediaFile(options?)` and `Picker.pickMediaFiles(options?)` open the system photo
picker: Apple's on iOS, and Android's photo picker, or Google Play's backport of it, on Android.
Neither needs a permission. They resolve like `pickFile` and `pickFiles`: `undefined` or `[]` on
dismissal ([ADR-0043](docs/adr/0043-media-library-picks-import-through-the-system-photo-picker.md)).

```ts
const controller = new AbortController();
let timer: ReturnType<typeof setTimeout> | undefined;
try {
  const media = await Picker.pickMediaFiles({
    kinds: ["image", "video"],
    limit: 5,
    signal: controller.signal,
    onImportStart: (count) => {
      showSpinner(`Importing ${count} items…`);
      // Time spent browsing doesn't count: the deadline starts with the import.
      timer = setTimeout(() => controller.abort(), 60_000);
    },
  });
} finally {
  clearTimeout(timer);
}
```

- Every result is an import, as with `mode: 'copy'`: an app-owned `file://` copy, published all
  together or not at all. There is no open mode.
- `kinds` takes `'image'` and `'video'`. Left out or empty, the picker offers both.
- `limit` (only `pickMediaFiles`) is the most files the user may choose, a whole number of 1 or
  more. Without it the picker allows as many as it can: no limit on iOS, the photo picker's maximum
  on Android (100 on stock Android). A larger limit allows that maximum. On an Android device
  without the photo picker, the file chooser that stands in cannot cap the count, so an
  unspecified `limit` of the selected files is imported.
- Files keep their original format: an iPhone photo arrives as HEIC and a video as HEVC. A Live
  Photo arrives as its still image. Location metadata stays as the OS hands it over: Android
  removes it by default and iOS keeps it.
- The order of the result is unspecified.
- `onImportStart(count)` runs once, after the picker closes with a selection and before the
  first copy. The photo picker closes before files load, and an item stored only in iCloud
  downloads first, so this is when to show progress. It never runs on dismissal.
- If one item cannot be loaded, such as an iCloud photo while offline, the whole pick rejects
  `ioError` after its partial copies are removed. The library sets no timeout; abort through
  `signal` as above.

### Cancellation

All three pick methods accept an optional `signal: AbortSignal` to cancel the
chooser or an import. Create a new controller for each operation and connect your
Cancel action to `controller.abort()` while awaiting the result:

```ts
import { FileSystemError, Picker } from "react-native-nitro-file-manager";

const controller = new AbortController();
const pending = Picker.pickFiles({ mode: "copy", signal: controller.signal });
// Your Cancel handler can call controller.abort() while pending is unsettled.
try {
  const files = await pending;
  console.log(files.length === 0 ? "Chooser dismissed" : `Imported ${files.length} files`);
} catch (error) {
  if (error instanceof FileSystemError && error.code === "cancelled") {
    console.log("Picking or importing was cancelled");
  } else {
    throw error;
  }
}
```

Chooser dismissal is normal absence (`undefined` for a single file/directory,
`[]` for multiple files). Programmatic abort rejects with a `FileSystemError` whose
code is `cancelled`; an already-aborted signal shows no chooser. An abort while the
chooser is on screen rejects at once, although the chooser may close later. Once a
copy-mode import has started copying, the abort rejects only after the import has removed
its partial files, so a retry starts clean. Late results are discarded. Native completion wins against a
later abort, so an abort cannot undo an already-committed success.

Only one chooser can be presented at a time; a second pick rejects
`busy`. A cancelled chooser keeps its slot until it is actually dismissed. A pick or
export while your app is not the foreground app rejects `notForeground` at once, on both
platforms, and the chooser is not shown when the app returns; retry once `AppState` is
`active`.
The native chooser may cover your app's Cancel button; once it returns, that button
can cancel a still-running import. There is **no byte-progress API** for picking or
importing in v1.

### Exporting a copy

`Picker.exportFile(file, options?)` shows the system "save to" chooser and resolves
with the destination as a `File`, or `undefined` when the chooser is dismissed. The
export is **always a copy**: the source stays where it is and is never modified.

```ts
const report = FileSystem.file(`${FileSystem.cacheDirectory}report.pdf`);
const saved = await Picker.exportFile(report, { suggestedName: "Q3 report.pdf" });
if (saved !== undefined) {
  console.log(`saved to ${saved.uri}`);
  const token = await Picker.persist(saved); // optional: keep access across launches
}
```

- `suggestedName` is the filename the chooser proposes; it defaults to the source
  basename and the user can still change it. It must be a single filename: an empty
  name, `.`, `..`, a separator, or a control character rejects `invalidArgument`
  before UI. On iOS a differently named export offers a temporary renamed copy so
  both platforms propose the same name; that staging is removed when the request ends.
- `initialDirectory` and `signal` behave as for `pickFile`. Only one chooser can be
  presented at a time, a pre-aborted signal shows no UI, and an abort after the
  destination is written cannot undo it. On Android, an abort while the file is
  copied into the destination rejects only after the export has tried to remove the
  partial destination.
- The destination is **opened in place** for the current workflow, like an
  `open`-mode pick: later writes reach the chosen location, and `Picker.persist`
  can register it for later launches. On iOS it is a security-scoped `file://`
  location; on Android a `content://` document of the chosen provider.
- A foreign or directory entry rejects `invalidArgument`; a missing source rejects
  `notFound`. If the provider refuses the write after the document was created, the
  request rejects with that error and attempts to remove the partial destination.
  `asset://` sources are exported through their normal read path on Android.

### Saving and forgetting access

`persist(entry): Promise<string>`, `listRegistrations(): Promise<PickerRegistration[]>`,
`restore(token): Promise<File | Directory>`, and `forget(token): Promise<void>` are
**all asynchronous**. Await each operation.
`persist` establishes and verifies durable access, saves a managed registration in
app-private durable storage, then returns its opaque token. Sandbox entries need
no external grant, but must exist and have the expected kind. Persisting a cache
file does not preserve its cache contents.

Store each token in your own durable storage so you can restore or forget it on a
later launch. In this example, `storage` represents your app's durable key-value
store; forgetting also removes the app's saved token:

```ts
const folder = await Picker.pickDirectory();
if (folder !== undefined) {
  const token = await Picker.persist(folder);
  storage.set("exportFolder", token);
}

// On a later launch:
const token = storage.getString("exportFolder");
if (token !== undefined) {
  const restored = await Picker.restore(token);
  if (restored.isDirectory) await restored.createFile("export.csv").writeText(csv);

  // When this saved registration is no longer needed:
  await Picker.forget(token);
  storage.delete("exportFolder");

  // The live object still has access after forget:
  if (restored.isDirectory) console.log(await restored.list());
}
```

Recover tokens that your app lost before saving them with `Picker.listRegistrations()`:

```ts
const registrations = await Picker.listRegistrations();
for (const { token, basename, isDirectory } of registrations) {
  console.log(token, basename, isDirectory);
  // Choose a token to restore, or forget a registration your app no longer needs.
}
```

Listing reads stored metadata without opening provider documents or checking current
access. Missing, offline, or revoked sources remain discoverable; `restore` verifies
access and can reject while retaining the registration. `basename` is captured when
persisted and does not follow later renames; it is `undefined` for registrations saved
by older versions. Result order is unspecified.

Each `persist` call creates an **independent registration**, even for the same
entry. Track every returned token: overwriting your stored token does not forget
its old registration. Forgetting one token never invalidates another registration
for the same location. Repeated `forget` calls for a validly formed, already-missing
token succeed. Forget invalidates only that registration; it does not delete the
source or any imported copy.

Tokens are versioned registration IDs, not embedded bookmarks or URIs. Treat them
as opaque: do not parse, construct, or reuse a URI string in their place. Malformed
tokens, old payload tokens, and tokens for another platform or version reject
`invalidArgument`. Restoring a forgotten/missing registration or deleted source
rejects `notFound`; revoked access rejects `permissionDenied`. Other failures keep
their filesystem error code. A failed restore **retains** the registration for a
later retry or explicit forget.

On Android, restoring a document covered by a saved tree grant may return a
tree-document URI rather than its originally picked bare document URI. Both
identify the same document; use the restored entry's URI for subsequent access.

Existing `File`, `Directory`, and `FileHandle` objects retain access after forget,
including descendants and URI-created entries made while access is live. In-flight
native work retains the access it needs too. A URI string alone is not an access
lease and cannot restore external access after a process restart. The underlying
library-owned grant is eventually released once no saved registration or live
native holder needs it; grants owned by the host app are respected. Release is not
tied to a JS lexical scope, a forced GC, or a fixed deadline. Close file handles
explicitly in `finally` for deterministic handle cleanup. A React runtime reload
is not process death, and native holders may survive it.

The example app's Pickers module has driver screens for import, multi-import, export,
grant survival across a kill, Activity recreation, external providers, abort under the
chooser and process death.

## Sharing

### Share files

`Sharing.share(fileOrFiles, options?)` prepares native-owned copies, then opens the
system share sheet. It accepts local files, bundled assets, and readable picked
documents, including Android provider streams with unknown sizes.

```ts
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";

const report = FileSystem.file(`${FileSystem.cacheDirectory}report.txt`);
await report.writeText("Quarterly report");
const result = await Sharing.share(report, {
  text: "Please review the attached quarterly report.",
  subject: "Quarterly report",
});
await report.remove(); // recipients read the prepared copy, not this original
if (result.outcome === "handed-off") {
  console.log(`Sent to ${result.activity ?? "an unreported target"}`);
}
```

```ts
const controller = new AbortController();
try {
  await Sharing.share([photo, receipt], {
    signal: controller.signal,
    onProgress: ({ bytesDone, totalBytes, filesDone, totalFiles }) => {
      updatePreparation({ bytesDone, totalBytes, filesDone, totalFiles });
    },
  });
} catch (error) {
  if (error instanceof FileSystemError && error.code === "cancelled") {
    // Preparation was cancelled; native cleanup may still be finishing.
  } else {
    throw error;
  }
}
// From the app's Cancel action: controller.abort()
```

- **Resolution means reported handoff or dismissal**, not successful delivery or
  completed recipient reads. The `ShareResult` reports `outcome: 'handed-off'` with
  the platform `activity` identifier when known (an iOS activity type or an Android
  component name), or `outcome: 'dismissed'` with no activity. On iOS, backing out of a
  chosen activity, such as Print then Cancel, is a dismissal; Android reports the choice
  itself, so the same steps there are a handoff.
- **Cancellation ends at presentation.** Until the library asks the system to show the
  sheet, accepted abort rejects `cancelled` promptly and prevents late presentation. After
  that, even while the sheet is still appearing, abort has no effect and cannot dismiss the
  recipient's UI or recall attachments.
- Every attachment must finish preparation before any UI appears. Keep originals
  stable during preparation. Batches preserve order, repeated entries, usable
  names and known MIME metadata; duplicate names are supported without renaming.
  Unsafe or empty names become `shared-file-N`, unknown MIME is sent as a generic
  binary type, and on Android a batch of mixed types is sent as `*/*`.
- Progress is preparation-only, approximately every 100 ms plus a final update.
  `totalBytes` is a source-metadata estimate, or `undefined` when any size is unknown. The final
  update sets a known `totalBytes` to `bytesDone`, as other progress does.
  `filesDone` counts completed attachments. There is no artificial size/count cap.
- The app must be in the foreground: otherwise sharing rejects `notForeground`
  (wait for `AppState` `active`). If the app leaves the foreground during preparation,
  for example after Home, the share rejects once and is never shown on return. On
  Android, `share()` or `openWith()` called straight after a `Picker` promise settles can
  reject the same way, because the chooser is still closing. Pickers and sharing use
  one presentation gate; competing requests reject `busy`. iPad anchoring
  is automatic.
- Copies use a dedicated share cache. On later shares, the library cleans copies
  eligible after 24 hours from presentation, protecting active native owners. The
  OS can evict cache earlier; this is not a recipient availability guarantee.
- Empty batches and foreign/directory objects reject `invalidArgument`; unreadable
  files retain their filesystem error codes. Storage/preparation failures generally
  use `ioError`. An expired-cache cleanup failure rejects before new preparation.
- `text` accompanies the attachments; `subject` is supplied to recipients that support
  a subject field. Both are optional and passed unchanged. Recipients may drop text
  when files are attached, so check the target app's behavior. Files are always
  required: `Sharing.share([], { text: 'Hello' })` rejects `invalidArgument`.
- Not supported: receiving shares from other apps, text-only or link-only shares,
  choosing the target app, an availability check, a title, renaming files or
  overriding their MIME type, a custom iPad anchor, and cache control.

For consumer tests, configure `Sharing.share.mockResolvedValue({ outcome: 'dismissed' })` through
the `/mock` entry; `createMockSharing()` returns independent strict mocks. An unconfigured
`share` rejects `cancelled` for an already-aborted signal.

### Open a file in another app

`Sharing.openWith(file): Promise<ShareResult>` presents the system's available file-opening
apps for one existing file. It returns `handed-off` or `dismissed`, just like `share()`.

```ts
import { FileSystemError, Sharing } from "react-native-nitro-file-manager";

try {
  const result = await Sharing.openWith(report);
  console.log(result.outcome, result.activity);
  // Keep report available: handoff does not mean the recipient has finished reading.
} catch (error) {
  if (error instanceof FileSystemError && error.code === "noHandler") {
    console.log("Install an app that can open this file type.");
  } else {
    throw error;
  }
}
```

- **Opens the original.** No library-managed copy is prepared. Do not remove, rename,
  overwrite or revoke access to the source while the recipient needs it. Opening does
  not guarantee editing or saving changes back. Use `Sharing.share()` for owned copies.
- **One file, one presentation.** Foreign objects/directories reject `invalidArgument`;
  competing picker, share or open requests reject `busy`, and a call while your app is not
  the foreground app rejects `notForeground`. There is no cancellation option.
  The presentation reservation may outlive the Promise; retry after the system UI closes
  and the app returns to the foreground.
- **Outcomes are handoffs, not reads.** `activity` is an iOS application bundle ID or
  Android flattened component when reported; it is absent on dismissal. Neither the
  result nor a later return to the app establishes that all recipient reads finished.
- **Errors.** Missing files reject `notFound`; access failures retain their filesystem
  codes. `noHandler` means the system found no opening app. An unfamiliar MIME type may
  still match a wildcard viewer, so it does not necessarily produce `noHandler`.
- **Android.** Local files use a FileProvider URI, so only files in the app's files,
  cache, external files and external cache directories can be opened. Elsewhere,
  `noBackupDirectory` and secondary volumes included, `openWith()` rejects
  `invalidArgument`; a missing file still rejects `notFound` first. `Sharing.share()`
  still works there, because it copies first. Picked content URIs are forwarded with
  read-only grants. `asset://` rejects `unsupportedScheme`; copy an asset to a local
  file first. The library manifest includes the scoped handler-visibility query.
- **iOS.** Native scoped access is retained through document sending. Provider/cloud
  availability can still change; a successful handoff is not a durability guarantee.
  Choosing an action extension such as Save to Files reports `dismissed`, even though
  the extension saved the file: iOS only reports sending to apps.

For consumer tests, configure `Sharing.openWith.mockResolvedValue({ outcome: 'dismissed' })`
or a handoff result. `openWith` and `share` mocks are independent and strict by default.

## Gallery

```ts
import { FileSystem, FileSystemError, Gallery } from "react-native-nitro-file-manager";

const photo = FileSystem.file(`${FileSystem.cacheDirectory}photo.png`);
// Write or copy valid image bytes into photo first.
try {
  const identifier = await Gallery.save(photo);
  // Saving is complete. The original remains yours; removing it won't remove the asset.
  console.log(identifier);
} catch (error) {
  if (error instanceof FileSystemError && error.code === "permissionDenied") {
    // Check the platform setup below and the app's Photos permission in Settings.
  } else {
    throw error;
  }
}
```

`Gallery.save(file): Promise<string>` copies one image or video into the device's media
library. Each successful call creates a separate asset. It resolves after the native save
completes, not when permission is granted or saving is merely scheduled.

- Keep the source and its provider access available and unchanged until the promise settles.
  The original is never moved, removed or modified by Gallery.
- Returned identifiers are opaque: a Photos asset local identifier on iOS, a `content://`
  MediaStore URI on Android. An iOS identifier cannot be passed to `FileSystem.file`.
  Saving does not grant read/delete access to the Photos library.
- MIME must be `image/*` or `video/*` with a concrete subtype. Unknown/non-media MIME,
  directories and foreign objects reject `invalidArgument`; missing files reject `notFound`.
  Input validation precedes permission requests. Undecodable bytes reject `ioError` with
  nothing saved: Photos decodes natively on iOS; Android runs a header decode (image bounds,
  or a `video/` track in the container) before any MediaStore row exists. This checks the
  container, not every frame, and the library does not transcode.
- Android supports the existing local, content-provider and bundled-asset backends and
  streams bytes natively. iOS retains scoped access through the Photos transaction.
- No albums, batch options, progress callbacks or cancellation are exposed.

**iOS setup:** add a nonempty usage description to the consuming app's Info.plist:

```xml
<key>NSPhotoLibraryAddUsageDescription</key>
<string>Save images and videos to your photo library.</string>
```

Gallery requests **add-only** authorization. A missing/empty key, denied permission or
restricted access rejects `permissionDenied`. Full-library read permission is not required.

**Android:** requires API 29+. Saves use MediaStore's pending-insert mechanism; no storage or
media-read permission is requested for adding the app's media. Older Android versions reject
`unsupported`, and `Gallery.supportsSave` is `false` there; adding `WRITE_EXTERNAL_STORAGE` does
not enable this API. Copy/publish
failures attempt to remove the newly inserted row, retaining the original error if cleanup fails.

For consumer tests, configure `Gallery.save.mockResolvedValue('opaque-id')` or
`mockRejectedValue(error)` through `/mock`; `createMockGallery()` returns independent strict
mocks.

## Network

`Network` moves one file's bytes between a local file and one URL, over plain HTTP that every
server speaks. The library owns only what native code must do for that move: streaming to and from
disk, progress, cancellation, resume and carrying a download or upload on while the app is suspended
([ADR-0024](docs/adr/0024-network-transfers-return.md)). Anything that needs knowledge of one
server or of the user's account stays with your app: retries, authentication and token refresh,
and server-specific upload protocols such as tus or S3 multipart. Pass `headers` per request.

Redirects are followed within the URL's origin. A redirect to another scheme, host or port is not
followed, so your `headers` and an upload's body never reach a server you did not name: a download
rejects `httpError` with the 3xx `status`, and an upload resolves with the 3xx reply, whose
`location` header you can follow yourself
([ADR-0042](docs/adr/0042-transfers-stop-at-a-redirect-to-another-origin.md)). Background transfers
on iOS are the exception: the system follows their redirects itself, to any origin. Certificates are
validated and the platform's idle timeouts apply; none of these has an option. For a deadline, pass `AbortSignal.timeout(ms)` where the runtime provides it, or
abort a controller from a timer. A started transfer runs until it
settles even when nothing holds its promise. Each transfer follows the request rules of `copy`:
an aborted signal starts nothing, an abort stops it soon and it rejects `cancelled` only after its
cleanup, and a transfer that already finished resolves even if the abort arrives just after.
Progress is a `ByteProgress` about every 100 ms, with a final update before the promise resolves
and nothing after it settles. On Android the library adds the `INTERNET` permission; on iOS, App
Transport Security still applies to `http://` URLs.

### Downloads

```ts
import { FileSystem, FileSystemError, Network } from "react-native-nitro-file-manager";

const folder = FileSystem.directory(`${FileSystem.documentDirectory}reports/`);
try {
  const file = await Network.download("https://example.com/report.pdf", folder, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60_000),
    onProgress: ({ bytesDone, totalBytes }) => setProgress(bytesDone, totalBytes),
  });
  console.log(file.uri);
} catch (error) {
  if (error instanceof FileSystemError && error.code === "httpError" && error.status === 404) {
    // Nothing was written.
  } else {
    throw error;
  }
}
```

`Network.download(url, to, options?)` sends a GET and resolves with the downloaded `File`.

- `to` is a `File`, the exact destination, or a `Directory`, which gets a file named from the
  reply's `Content-Disposition`, then the last segment of the final URL's path, then `download`.
  The name keeps its Unicode form. The server chooses that name, so with `overwrite: true` it also
  chooses which file in the folder is replaced: pass a `File`, or a folder that holds nothing
  else, when you do not trust the server.
- The body goes to a partial file named `.nfm-download-…` in the destination's folder and is
  swapped in when complete, so an existing file stays untouched until then (ADR-0018). An existing
  file rejects `alreadyExists` unless `overwrite`; a folder in the way rejects `isADirectory`; a
  missing parent rejects `notFound`.
- Any destination `copy` can write to works, Android picked folders and iOS picked folders
  included, with `copy`'s exceptions: a single picked Android document has no folder and is
  written in place, so it cannot be `resumable`.
- A reply outside 2xx rejects `httpError` with `error.status` and writes nothing. A server that
  cannot be reached, or a connection that fails mid-body, rejects `networkError`.
- A stopped or failed download deletes its partial file before it rejects, unless it is
  `resumable`. A crash can leave a partial file behind; nothing sweeps them.
- Downloads ask for `Accept-Encoding: identity` unless you pass that header, so byte counts and
  resumes refer to the file itself.

### Resumable downloads

```ts
try {
  await Network.download(url, file, { resumable: true, signal });
} catch (error) {
  if (error instanceof FileSystemError && error.resumeData !== undefined) {
    await storage.set("report-resume", error.resumeData); // the partial file is now yours
  }
}

// Later, perhaps after a relaunch, with a freshly signed URL:
const resumeData = await storage.get("report-resume");
await Network.resumeDownload(resumeData, { url: await signUrl("report.pdf") });
// Or give up and delete the partial file:
await Network.discardResumeData(resumeData);
```

With `resumable: true`, an abort rejects `cancelled` and a dropped connection rejects
`networkError`, and once a 2xx reply arrived, which makes the partial file, both keep it and set
`error.resumeData`; before that there is nothing to keep. On Android a picked document without its
folder has no room for a partial file, so `resumable: true` for one rejects `invalidArgument`.
Pause is an abort of a resumable download. The partial file belongs to your app from then on: the
library never deletes it except through `discardResumeData`, which does nothing when the file is
already gone.

`Network.resumeDownload(resumeData, options?)` continues into the same destination with the same
`overwrite`. Options are `url` (a new URL for the same file, such as a re-signed one), `headers`
(default: the original request's), `signal` and `onProgress`, whose `bytesDone` counts the bytes
already received. A resumed request that continues the partial file sends `Range` and `If-Range`
with the first reply's `ETag`, or its `Last-Modified` when it had no `ETag`; `If-Range` needs a
strong validator, so a weak `ETag` counts as none. The download starts over when the server sends
the whole file (the file changed, or the server ignores ranges), when the first reply had no
validator, or when the partial file is gone. A resumed download is always resumable: a failure,
such as `httpError` 403 from an expired signed URL, keeps the partial file and sets `resumeData`
again. Resume data is only valid on the platform that made it; anything else rejects
`invalidArgument`.

Resume data is plain base64 JSON, not encrypted. It holds the URL and the request headers of the
download that made it, `Authorization` and other tokens included, plus the destination folder's
path. Store it where you would store those tokens, such as the Keychain or the Android Keystore,
or resume with fresh `headers` and keep only what you need.

### Background downloads

A background download is a download the system carries on after your app is suspended or killed
([ADR-0032](docs/adr/0032-background-downloads-attach-by-id.md)). It is three requests and no
task object: start one under an `id` you choose, list the ones the library still holds, and
attach to one by its `id`.

```ts
import { FileSystem, Network } from "react-native-nitro-file-manager";

const folder = FileSystem.directory(`${FileSystem.documentDirectory}lessons/`);

async function fetchLesson(url: string) {
  if (!Network.supportsBackgroundDownloads) {
    return Network.download(url, folder, { onProgress }); // runs only while the app does
  }

  return Network.backgroundDownload(url, folder, { id: "lesson-12", onProgress });
}

// At launch: join every download that is still running or that finished meanwhile.
for (const { id } of await Network.pendingBackgroundDownloads()) {
  Network.attachBackgroundDownload(id, { onProgress }).then(showLesson, reportFailure);
}
```

- `Network.supportsBackgroundDownloads` is `true` on iOS and on Android 14 (API 34) and later,
  and `false` below. Where it is `false`, a start rejects `unsupported`, the list resolves
  `[]` and an attach rejects `notFound`; fall back to `Network.download`.
- `Network.backgroundDownload(url, to, options)` sends a GET and resolves with the `File`.
  `to` is a `File` or a `Directory`, named and placed as `download` does it, but it must be
  inside your app's own storage: move the file to a picked folder after it arrives. Options are
  `id` (required, a non-empty string), `headers`, `overwrite`, `allowMetered` (default
  `true`; `false` waits for an unmetered network), `signal` and `onProgress`. There is no
  `resumable`: the library continues a background download by itself.
- The library stores a **record** under the `id` before the transfer begins. The record holds
  the outcome until a start or an attach hands it to your app; then it is gone and the `id` is
  free again. After a JS reload or a relaunch the start's promise is gone and the record is not,
  so attach.
- `Network.pendingBackgroundDownloads()` resolves with one `{ id, url, state }` per record.
  `state` is `active`, `completed` or `failed`.
- `Network.attachBackgroundDownload(id, options?)` resolves with the `File`. A finished download
  settles at once: `completed` resolves, `failed` rejects with the stored code, and `status`
  for an `httpError`. An `active` download keeps the promise pending and reports progress,
  counting the bytes received before the attach. Several promises may wait on one `id`; all get
  the same outcome. An unknown `id` rejects `notFound`. Options are `signal` and `onProgress`.
- A start rejects before anything begins, and leaves no record, with `alreadyExists` when the
  `id` still has a record or the destination file exists without `overwrite` (the message says
  which); with `notForeground` when your app is not the foreground app; on Android with
  `permissionDenied` when the system does not let your app run user-initiated jobs (the
  `RUN_USER_INITIATED_JOBS` app op is denied), which waiting does not fix; with `invalidArgument`
  for a destination outside your app's storage, an empty `id` or a bad URL; and with `cancelled`
  for an aborted signal. Wait for `AppState` `active` before you start one.
- An abort on the start or on an attach cancels the download for every promise waiting on it:
  the transfer stops, its partial data and its record are removed, then the promises reject
  `cancelled`. A signal that is already aborted at an attach cancels an `active` download too.
  A download that already finished stays finished.
- A stop from outside is not an error. After a system stop, a low-memory kill, a stop from Android's
  Task Manager, a reboot or a swipe in the iOS app switcher, the record stays `active` and the
  download continues: on iOS at the latest when your app next runs, on Android when the system runs
  its job again or, for a job the system dropped, when your app next loads this library, calls
  `pendingBackgroundDownloads()`, or attaches to a download that is still `active` while it is the
  foreground app. Coming to the foreground alone does not. That new job is best effort: if the
  system refuses it, the record stays `active`, an attach keeps waiting, and the next of those calls
  asks again. After a low-memory kill Android may hold the transfer until it next checks its jobs,
  often at your app's next launch. On iOS the library starts a transfer the system cancelled again
  at once. If the system cancels that one too before a single byte arrived, the library waits for
  the next launch.
- A reply outside 2xx ends the download as `failed` with `httpError`, and a destination problem
  with `download`'s code. A failed download keeps no partial data, with `download`'s one
  exception: a file that was complete when its swap failed is kept beside the destination, and
  the error names it.
- A device with no network is not a failure: the system holds the download until one returns.
  A connection that fails while online is judged by progress on Android: an attempt that
  received new bytes is followed by another from the partial file, and one that received none
  ends the download as `failed` with `networkError`. On iOS the system continues a dropped
  connection by itself, with range requests from where it stopped, and only an error it gives
  up on is stored as `networkError`. There is no retry count and no backoff setting.
- Request `headers` are stored unencrypted in your app's private storage until the outcome
  reaches your app. The request carries no cookie and no stored credential of your app's shared
  stores, as `download`'s does not; pass a cookie in `headers`.

**iOS setup.** The system relaunches your app in the background when a download ends. Forward
that event from your app delegate; UIKit calls it there even when your app uses scenes. Posting
a notification needs no import of the module:

```swift
func application(
  _ application: UIApplication,
  handleEventsForBackgroundURLSession identifier: String,
  completionHandler: @escaping () -> Void
) {
  NotificationCenter.default.post(
    name: Notification.Name("NitroFileManagerBackgroundSessionEvents"),
    object: identifier,
    userInfo: ["completionHandler": completionHandler]
  )
}
```

**Android setup.** A background download runs as a user-initiated data transfer job. The library
adds the `RUN_USER_INITIATED_JOBS` and `ACCESS_NETWORK_STATE` permissions and its job service:
no prompt and no Play Console declaration. It adds no foreground service and no boot
permission, so after a reboot a download waits until your app is opened.

The job shows a notification with the destination file's name, the progress and a Cancel
action. Android shows it only when your app holds `POST_NOTIFICATIONS`, which the library does
not add: declare it in your manifest and request it on Android 13 and later, for example with
`PermissionsAndroid.request`. Without the permission the download still runs; only the
notification is missing. When the user presses Cancel while no JS is waiting, the record is
kept as `failed` with `cancelled`.

```xml
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
```

To translate the notification, define these strings in your app's resources; to change its
icon, add a drawable named `nitro_file_manager_download_icon`.

| Resource                                          | Default                                                     |
| ------------------------------------------------- | ----------------------------------------------------------- |
| `nitro_file_manager_download_channel_name`        | Downloads                                                   |
| `nitro_file_manager_download_channel_description` | Progress of downloads that continue while the app is closed |
| `nitro_file_manager_download_cancel`              | Cancel                                                      |
| `nitro_file_manager_download_fallback_title`      | Download (shown until a `Directory` download has its name)  |

### Uploads

```ts
const result = await Network.upload(photo, "https://example.com/photos", {
  method: "PUT",
  headers: { Authorization: `Bearer ${token}` },
  body: { type: "multipart", fieldName: "photo", fields: { album: "Holiday" } },
  onProgress: ({ bytesDone, totalBytes }) => setProgress(bytesDone, totalBytes),
});
if (result.status !== 201) console.warn(result.body);
```

`Network.upload(file, url, options?)` resolves with `{ status, headers, body }` for any status,
since an error reply often carries a body the app needs; header names are lowercase. The reply's
body is kept in memory, so one larger than 16 MiB rejects `networkError`. `method` is
`POST` (default), `PUT` or `PATCH`. `body` is `{ type: "binary" }` (default: the file's bytes are
the whole body) or `{ type: "multipart", fieldName?, fields? }`, which sends `fields` as text parts
in key order and then the file as a part named `fieldName` (default `file`). `mimeType` sets the
file's content type, defaulting to the file's `type`, then `application/octet-stream`. The source
is any `File` the library can read: `file://`, and on Android `content://` and `asset://`. A
`Directory` or an object this library did not create rejects `invalidArgument`, and a missing
file rejects `notFound`. Progress counts the whole request body, multipart framing included.
On iOS a multipart body is first written to a temporary file, removed when the upload settles, so
it needs free space for a copy of the file; Android streams it. A `networkError` does not prove
the server did not get the request: the reply can be lost after the server acted on it, also when
it is cut inside its body. If your server must act once per upload, send a header it can recognise,
such as an idempotency key, as for background uploads.

### Background uploads

A background upload is an upload the system carries on after your app is suspended or killed
([ADR-0036](docs/adr/0036-background-uploads-send-a-snapshot.md)). It has the shape of a
background download: start one under an `id` you choose, list the ones the library still holds,
and attach to one by its `id`. Upload ids are apart from download ids.

```ts
import { Network } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

async function sendReport(file: File) {
  if (!Network.supportsBackgroundUploads) {
    return Network.upload(file, url, { headers }); // runs only while the app does
  }

  // A key of your own lets the server see that a request it already handled came again.
  const id = `report-${reportId}`;
  return Network.backgroundUpload(file, url, {
    id,
    headers: { ...headers, "Idempotency-Key": id },
  });
}

// At launch: join every upload that is still running or that ended meanwhile.
for (const { id } of await Network.pendingBackgroundUploads()) {
  Network.attachBackgroundUpload(id).then(({ status, headers }) => {
    if (status >= 200 && status < 300) markSent(id, headers.location);
    else reportRejected(id, status);
  }, reportFailure);
}
```

- `Network.supportsBackgroundUploads` is `true` on iOS and on Android 14 (API 34) and later,
  and `false` below. Where it is `false`, a start rejects `unsupported`, the list resolves `[]`
  and an attach rejects `notFound`; fall back to `Network.upload`.
- `Network.backgroundUpload(file, url, options)` sends the same request `upload` sends for the
  same options: `method`, `headers`, `body` (binary or multipart) and `mimeType`, plus `id`
  (required, a non-empty string), `allowMetered` (default `true`; `false` waits for an
  unmetered network), `signal` and `onProgress`. The source is any `File` `upload` accepts.
- It resolves with `{ status, headers }` for any status. **There is no `body`**: the reply may
  arrive while your app is not running, and only its status and headers are kept. A resolved
  upload, and a record in state `completed`, means that a reply arrived, not that the server
  accepted the file: check `status`.
- The library stores a **record** under the `id` first. It then writes a **snapshot** of the
  whole request body, the file's bytes or the finished multipart form, into its own storage, and
  sends that. The snapshot costs a second copy of the body on disk, and the time to write it
  before the first byte goes out. It is deleted when the upload ends, with a reply, a failure or
  a cancel; only the reply's status and headers, or the error, wait for an attach. The snapshot is
  written as soon as the upload starts, also while the device is offline. The first progress
  update, `bytesDone: 0` with the body's total, says it is complete: from then on the file may
  change or be deleted, and the upload still sends the original bytes. Until then, leave it in
  place. No path to the snapshot reaches your app.
- A start rejects, and leaves no record, with `alreadyExists` when the `id` still has a record;
  with `notForeground` when your app is not the foreground app; on Android with
  `permissionDenied` when the system does not let your app run user-initiated jobs; with
  `invalidArgument` for an empty `id`, a bad URL, a `Directory` or an object this library did
  not create; with `cancelled` for an aborted
  signal; and with the snapshot's own code when it cannot be written while the start's promise
  waits, such as `notFound` for a missing file. Wait for `AppState` `active` before you start.
- `Network.pendingBackgroundUploads()` resolves with one `{ id, url, state }` per record, with
  `state` `active`, `completed` or `failed`. `Network.attachBackgroundUpload(id, options?)`
  joins one: a stored reply resolves at once, a stored failure rejects with its code, and an
  `active` upload reports progress and settles when it ends. Every promise waiting on one `id`
  gets the same outcome, and once it is delivered the record is gone and the `id` is free.
- Any reply ends the upload, whatever its status, and nothing is sent after it. A connection that
  fails while the device is online is followed by another attempt, from the first byte of the
  snapshot, only when it sent more bytes than every attempt before it; otherwise the upload ends
  as `failed` with `networkError`. Being offline is not an attempt: the upload waits for a
  network. On iOS the system may send the body again by itself, and then it decides when to give
  up. **Progress starts again from zero** whenever the body is sent again.
- A stop from outside (the system, low memory, a reboot, the app switcher, Android's Task Manager)
  is not an error: the record stays `active` and the snapshot is sent again from its first byte, on
  iOS at the latest when your app next runs, on Android when the system runs its job again or, for a
  job the system dropped, when your app next loads this library or calls
  `pendingBackgroundUploads()` or attaches to an upload that is still `active` while it is the
  foreground app, best effort as for a download. After a low-memory kill Android may hold the
  transfer until it next checks its jobs, often at your app's next launch. On iOS a transfer the
  system cancelled is sent again at once; if the system cancels that one too before a byte went out,
  the library waits for the next launch. A snapshot a killed process did not finish is made again
  when your app next runs; if the file cannot be read by then, the upload ends as `failed` with that
  error.
- **The server can receive the same request more than once**: after a dropped connection, after a
  stop from outside, and when a reply was lost on its way back or arrived just before the process
  died. The library cannot tell these apart. If your server must act once per upload, send a
  header it can recognise, such as an idempotency key, and have it answer a repeat with the first
  result.
- Only your cancel, an abort on the start or on an attach, and Cancel on the Android notification
  end an upload as `cancelled`; the snapshot and the record are removed first. An upload whose
  reply has arrived resolves anyway.
- Request and reply headers are stored unencrypted in your app's private storage until the outcome
  reaches your app.

**Setup.** It is the setup of background downloads: on iOS, forward
`handleEventsForBackgroundURLSession` from your app delegate as shown above (one forward serves
both); on Android, nothing new is merged into your manifest, and the job shows a notification
with the file's name, the progress and a Cancel action when your app holds `POST_NOTIFICATIONS`.
When the user presses Cancel while no JS is waiting, the record is kept as `failed` with
`cancelled`. To translate the notification, define these strings; to change its icon, add a
drawable named `nitro_file_manager_upload_icon`.

| Resource                                        | Default                                                   |
| ----------------------------------------------- | --------------------------------------------------------- |
| `nitro_file_manager_upload_channel_name`        | Uploads                                                   |
| `nitro_file_manager_upload_channel_description` | Progress of uploads that continue while the app is closed |
| `nitro_file_manager_upload_cancel`              | Cancel                                                    |
| `nitro_file_manager_upload_fallback_title`      | Upload (shown until the snapshot has the file's name)     |

## Platform notes

### URIs and validation

Every location is a URI string. Both platforms accept absolute `file://` URIs with an empty or
`localhost` authority, normalized to an empty authority. Raw paths, query strings, fragments,
malformed percent escapes, encoded slashes and NUL (including encoded NUL) are rejected with
`invalidPath` before any native call. Paths are decoded once and dot segments are normalized
lexically. Android additionally accepts `content://` documents and read-only `asset://` URIs; any
other scheme is `unsupportedScheme`.

On iOS a symlink as the final path component is rejected, while symlinked parents are followed.
Writes into the app bundle are blocked by a resolved-path check; that is a guard against mistakes,
not a security boundary against hard links or concurrent external changes.

On Android, removing, copying and listing a `file://` folder walk it by path. That too is no
security boundary against another app that changes the folder while the walk runs.

```ts
const file = FileSystem.file(`${FileSystem.cacheDirectory}example.txt`);
try {
  await file.writeText("Hello");
  console.log(await file.text());
} finally {
  await file.remove({ idempotent: true });
}
```

### Android URI schemes

- `file://` is the local filesystem, with the same validation and normalization as iOS.
- `asset://` is the APK's assets, served by `AssetManager`. Read-only, no timestamps,
  and `FileSystem.bundleDirectory` is `asset:///`. Compressed assets report `size` as
  `undefined`; metadata never scans their contents. Uncompressed assets report their
  descriptor length. Directory `getSize()` still counts all bytes asynchronously.
- `content://` is a single document served by a `ContentProvider`. The URI is kept as
  given (only the scheme is lowercased); `basename` is the provider's display name,
  `type` is the provider's type, and `parentUri` is `undefined`. `Directory` objects reject
  with `unsupportedScheme`; `rename` rejects with `permissionDenied`. Documents are never
  created: a write to a missing document is `notFound`, and providers create documents
  through their own APIs.
  Whether a document can be written or deleted is the provider's decision, surfaced
  as `permissionDenied`. Handles need a provider that serves seekable descriptors.
  A `move` across backends is copy then delete and is not atomic.
- `content://` **tree URIs** from the Storage Access Framework (a directory the user
  granted through the system picker, `content://<authority>/tree/...`) are full
  directories: `Directory` objects work, `list()` returns tree documents, children
  can be created, renamed, written, and deleted, and `parentUri` is known for
  entries reached through their parent. Directory URIs for this scheme do not end
  in `/`. A rename inside the tree is a provider rename; a move elsewhere is copy
  then delete. Tree entries cannot be watched.
  A provider failure is not a missing entry. An entry reads as missing only when the provider
  answers as it does for a document that is gone: no cursor, no row, or
  `IllegalArgumentException`. Any other failed answer rejects, `permissionDenied` for a refusal
  and `ioError` otherwise: `info()` throws rather than returning `exists: false`, and
  `remove({ idempotent: true })` rejects rather than resolving. `exists` reads `false` and
  `size`, `type` and `modificationTime` read `undefined`, as on iOS, so
  `info()` is the call that tells a failure from a missing entry. A folder the provider is still
  loading, such as a cloud folder that is not cached yet, rejects `ioError` for `list()`,
  `listInfo()` and any call that finds a child by name. The library does not wait, so call
  again. A rename the provider completes under another name rejects `ioError` with that name in
  the message; the entry stays under it and the object's `uri` is unchanged.

### App-specific external files

On Android, `FileSystem.externalFilesDirectory` is the app's persistent external-files directory,
returned as a `file://` URI ending in `/`. It is the persistent sibling of `externalCacheDirectory`.
The app needs no additional storage permission to read or write there. Contents are removed on
uninstall, and external storage can become unavailable. The getter returns `undefined` on iOS or
when the Android location is unavailable.

`FileSystem.externalFilesDirectories` returns the app's external-files directory URIs
across available Android volumes, including secondary volumes such as SD cards. The primary
volume comes first; unavailable volumes are omitted. It returns `[]` on iOS or when no
external volumes are available. These locations have the same access and lifetime as
`externalFilesDirectory`.

```ts
import { FileSystem } from "react-native-nitro-file-manager";

const uri = FileSystem.externalFilesDirectory;
if (uri !== undefined) {
  const directory = FileSystem.directory(uri);
  const example = directory.createFile("external-example.txt");
  try {
    await example.writeText("App-owned external file");
    console.log(await example.text());
  } finally {
    await example.remove();
  }
}
```

### iOS shared containers

Apps that share files with widgets, extensions, or other apps must enable the same
App Groups identifiers in each target's Signing & Capabilities. Also list the IDs
in the consuming app's Info.plist so the library can resolve their directory URIs:

```xml
<key>NitroFileManagerAppGroups</key>
<array>
  <string>group.com.example.app</string>
</array>
```

`FileSystem.appleSharedContainers` maps configured, resolvable IDs to directory
URIs. The Info.plist list does not grant access or replace entitlements. Apps without
App Groups need no configuration and receive an empty map; Android always returns
an empty map. Unresolved group IDs are omitted.

### iOS privacy manifest

The pod bundles `PrivacyInfo.xcprivacy` as a resource bundle. It declares the required-reason
APIs the library calls: file timestamps (`stat`, `fstat` and URL resource dates, reasons `0A2A.1`
and `3B52.1`) and disk space (the `volumeAvailableCapacity` keys, reasons `E174.1` and `85F4.1`).
The library collects no data and does not track. Where your app uses the same API categories
directly, it still declares its own reasons.

## Testing with Jest

The package provides an opt-in mock. It does not load React Native or Nitro and
does not access the filesystem. Register the published setup helper in your
existing Jest configuration:

```js
setupFiles: ["react-native-nitro-file-manager/jest/setup"];
```

Alternatively, register the mock explicitly in your own setup file, following
the pattern used by `react-native-permissions`. Choose one setup approach:

```js
// jest.setup.js
jest.mock("react-native-nitro-file-manager", () => require("react-native-nitro-file-manager/mock"));
```

Include that file in your existing Jest configuration:

```js
setupFiles: ["<rootDir>/jest.setup.js"];
```

The mock exports `FileSystem`, `createMockFileSystem`, `createMockFile`,
`createMockDirectory`, `createMockFileHandle`, `createMockWatchSubscription`,
`Picker`, `createMockPicker`, `Sharing`, `createMockSharing`, `Gallery`,
`createMockGallery`, `Network`, `createMockNetwork` and `replayTransfer`, plus the package's
runtime exports (`FileSystemError`, `FILE_SYSTEM_ERROR_CODES`, `Paths`, and the `File`,
`Directory`, `FileHandle`, `FileSystemEntry`, `FileSystemClient`, `WatchSubscription`,
`PickerClient`, `SharingClient`, `GalleryClient` and `NetworkClient` classes) so application code that imports them
still resolves. All `Picker` methods are asynchronous and reject until configured.
Use `mockResolvedValue(undefined)` for single-file/directory dismissal and
`mockResolvedValue([])` for multi-file dismissal; a successful pick resolves with
`createMockFile(...)`, an array of files, or `createMockDirectory(...)` as appropriate.
Configure `persist` with `mockResolvedValue(token)`, `restore` with
`mockResolvedValue(entry)`, and `forget` with `mockResolvedValue(undefined)`.
An unconfigured `pickFile`, `pickFiles`, `pickMediaFile`, `pickMediaFiles`, `pickDirectory`
or `exportFile` rejects `cancelled` for an already-aborted signal. Use `mockRejectedValue(new FileSystemError(...))`
for other failures, including an abort while the chooser is open; the mock does not simulate
choosers, imports, registrations, or grants.
The constructor is `new FileSystemError(code, detail, options?)`, where the optional
`options` take a `cause`, as `new Error(message, { cause })` does, and a failed transfer's
`status` and `resumeData`: `new FileSystemError('httpError', 'HTTP 404', { status: 404 })`.
The entry builders return objects that inherit from `File` and `Directory`, so
`instanceof` and `isDirectory` both narrow them. Every member is an own mock, so none reaches
native code. TypeScript consumers need Jest types in their test project
(`@types/jest`). These types are not required by the production entry point.

Configure objects for each test, then return them from the factory:

```ts
import { FileSystem } from "react-native-nitro-file-manager";
import { createMockFile, createMockFileSystem } from "react-native-nitro-file-manager/mock";

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(FileSystem, createMockFileSystem());
});

it("reads configured contents", async () => {
  const uri = `${FileSystem.documentDirectory}settings.json`;
  const file = createMockFile(uri, { exists: true, size: 16 });
  file.text.mockResolvedValue('{"theme":"dark"}');
  jest.mocked(FileSystem.file).mockReturnValue(file);

  const contents = await FileSystem.file(uri).text();

  expect(contents).toBe('{"theme":"dark"}');
});
```

In application tests, invoke your application code in place of the direct read.
Use `file.text.mockRejectedValueOnce(new FileSystemError('notFound', 'Read failed'))`
for failure paths so `error.code` checks behave as they do in the app,
`directory.list.mockResolvedValue([file])` for listings, and
`file.open.mockReturnValue(handle)` with `createMockFileHandle()` to assert that
your code calls `handle.close()`. Binary reads use `ArrayBuffer`, not `Uint8Array`.

Watch handlers are tested by driving a mock subscription by hand. An entry's
`watch` mock is unconfigured until you give it an implementation:

```ts
import {
  createMockDirectory,
  createMockFile,
  createMockWatchSubscription,
} from "react-native-nitro-file-manager/mock";

const inbox = createMockDirectory("file:///mock/documents/inbox/", { exists: true });
inbox.watch.mockImplementation((listener) => createMockWatchSubscription(listener, inbox.uri));

const subscription = startImporting(inbox); // your code calls inbox.watch(...)
subscription.emit({
  type: "created",
  target: createMockFile(`${inbox.uri}a.pdf`, { exists: true }),
});
```

`emit` delivers the event to the listener; a `deleted` or `renamed` event whose target
is the watched entry ends the subscription afterwards, as the native watcher would.

### Mock defaults

- Root `file` and `directory` return fresh objects, even for the same URI.
- Root `publish` resolves a mock `File`, honours `name` and `folder`, and rejects with
  `cancelled` for an already-aborted signal. `FileSystem.supportsPublish` and
  `Gallery.supportsSave` are `true` and writable, so a test can play a device that cannot publish
  or save to the media library.
- Cache, document, and bundle URIs are `file:///mock/cache/`,
  `file:///mock/documents/`, and `file:///mock/bundle/`. Platform-specific locations
  are undefined and shared containers are empty; these are fixtures, not platform detection.
- Disk queries return 1 GiB total and 512 MiB available. Override their mock returns as needed.
- Entries preserve the supplied URI, derive `basename`, and default to `exists: false`.
  Optional metadata is undefined. Pass metadata overrides to the builders; `info()`
  returns a fresh snapshot of the mock's current metadata, including file `type`.
  Supply directory URIs with a trailing `/`.
- Unconfigured `hash()`, `copy()`, `move()`, `getSize()`, `list()` and `listInfo()` reject with
  `cancelled` for an already-aborted signal. `hash()`, `copy()` and `move()` accept `onProgress` and never call it. `listInfo()` checks the signal before it reads
  the configured `list()` result.
- `listInfo()` derives fresh snapshots from the directory's configured `list()` result, with
  `exists: true` for every listed row. Configure children with `exists: true` and the metadata your
  test needs, or override `listInfo` directly. An unconfigured `list()` still rejects.
- Unconfigured `Network.download`, `resumeDownload` and `upload` reject with `cancelled` for an
  already-aborted signal. To test transfer UI, configure one with `replayTransfer`, which plays a
  progress sequence to `onProgress` before it settles and rejects `cancelled` on an abort:
  `Network.download.mockImplementation((_url, _to, options) => replayTransfer(options, { progress, result: createMockFile(uri) }))`.
- `Network.supportsBackgroundDownloads` is `true` and writable, so a test can play a device
  without background downloads. `pendingBackgroundDownloads` resolves `[]` until a test fills it
  with `mockResolvedValue`. An unconfigured `backgroundDownload` rejects with `cancelled` for an
  already-aborted signal; `attachBackgroundDownload` does not, as the real one leaves that to
  native. `replayTransfer` plays both.
- `Network.supportsBackgroundUploads` is `true` and writable, and `pendingBackgroundUploads`
  resolves `[]` until a test fills it. An unconfigured `backgroundUpload` rejects with
  `cancelled` for an already-aborted signal; `attachBackgroundUpload` does not. `replayTransfer`
  plays both, with a `{ status, headers }` result.
- Other unconfigured I/O throws or rejects with a mock-configuration error. This includes
  `entry()` and `findEntry()`, which cannot determine an entry's type without a filesystem, and the
  `readableStream()` and `writableStream()` methods, which need a configured stream.
- Handles default to mode `read` and `isOpen: true`; `getOffset()`, `getSize()`, `seek()`, and `truncate()` throw until configured.
  `close()` is an inspectable no-op. It does not update lifecycle state.

This is not an in-memory filesystem: configured writes do not populate reads,
moves do not update URIs, and handle operations do not advance offsets. Configure
the observations needed by your test. Native correctness is covered by Harness.

```ts
import { createMockDirectory, createMockFile } from "react-native-nitro-file-manager/mock";

const folder = createMockDirectory("file:///mock/reports/", { exists: true });
folder.list.mockResolvedValue([
  createMockFile(`${folder.uri}empty.txt`, { exists: true, size: 0, type: "text/plain" }),
  createMockDirectory(`${folder.uri}archive/`, { exists: true }),
]);
const rows = await folder.listInfo(); // file MIME and zero bytes; directory size/type are undefined
```

### Isolation

`jest.clearAllMocks()` clears call history only. It does not remove configured
returns or unused one-shot responses. `jest.resetAllMocks()` (or `resetMocks: true`)
also removes implementations, including the defaults. The `beforeEach` above
restores the root without replacing its identity; create new files, directories,
and handles after resetting. `restoreAllMocks()` alone does not reset these `jest.fn()` objects.

### Validate the mock

The example app owns the Jest runner. Root commands delegate to it:

- `bun run test` uses `example/jest.config.js` to run source unit tests with the
  React Native preset and compiled consumer-mock tests as separate projects.
- `bun run harness:ios` and `bun run harness:android` use
  `example/jest.harness.config.mjs` and discover only `.harness.*` files.

Shared `.harness.ts` suites run on both platforms. Where an expectation differs,
branch on `Platform.OS` inside the test or through a platform-keyed constant at the
top of the file. A test that runs on only one platform goes in `<subject>.ios.harness.ts`
or `<subject>.android.harness.ts`, which Harness runs only on that platform
([ADR-0016](docs/adr/0016-one-platform-tests-live-in-platform-files.md)). Never
conditionally register a whole `describe` with `Platform.OS`: that can produce an empty
suite on the other platform.

The source unit-test project does not globally register the consumer mock:
future JS helpers should be tested as real implementations, mocking the native
boundary only when necessary. Currently the Jest assertions cover the consumer
mock; the real filesystem factory is covered by Harness.

The consumer-mock project uses `example/jest.mock.config.cjs` to test the published
setup helper and compiled `/mock` entry in Node without a TypeScript transform.
Build first, including after mock source changes:

```sh
bun run build
bun run test
bun run lint
```

## Developing this library

```sh
bun install
bun run codegen      # Nitrogen; rerun after editing src/specs/*.nitro.ts and commit nitrogen/generated
bun run typecheck
bun run lint
bun run format
bun run build        # typecheck + react-native-builder-bob into lib/
bun run test         # Jest: source unit tests and the compiled consumer mock (build first)
```

`bun run codegen` only generates bindings. The generated files under `nitrogen/generated/` are
committed because the native builds and CI consume them directly; generation alone proves
neither a native build nor behavior.

On-device Harness suites live in `example/__tests__` and run against an installed example app.
Build and install the debug app, then run the suite on the same simulator or emulator:

```sh
bun run --cwd example ios
bun run harness:ios

bun run --cwd example android
bun run harness:android
```

Rebuild after native changes; Harness commands do not build the app or search for app
artifacts. The iOS app command and Harness both default to iPhone 18 Pro on iOS 27.2. When
overriding `DEVICE_MODEL` or `IOS_VERSION`, use the same values for both commands; the same device
name on another iOS runtime is a different simulator installation.

Device-level QA for the system pickers, the share sheet and the media library is recorded as
Argent e2e tests under `.argent/e2e/`. Open work is tracked in GitHub Issues. Design decisions live in
`docs/adr/`; terms are in [GLOSSARY.md](GLOSSARY.md).

## Credits

Bootstrapped with [create-nitro-module](https://github.com/patrickkabwe/create-nitro-module).

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

## License

MIT. See [LICENSE](LICENSE).
