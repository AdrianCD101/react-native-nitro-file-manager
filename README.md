# react-native-nitro-file-manager

A file system library for React Native, built on [Nitro Modules](https://nitro.margelo.com).
`File`, `Directory`, `Paths` and `FileHandle` objects for app storage, plus the system document
picker, the share sheet, "open in another app" and the media library, all behind one
`FileSystemError` contract. Swift on iOS, Kotlin on Android, no shared C++.

[![Version](https://img.shields.io/npm/v/react-native-nitro-file-manager.svg)](https://www.npmjs.com/package/react-native-nitro-file-manager)
[![Downloads](https://img.shields.io/npm/dm/react-native-nitro-file-manager.svg)](https://www.npmjs.com/package/react-native-nitro-file-manager)
[![License](https://img.shields.io/npm/l/react-native-nitro-file-manager.svg)](https://github.com/AdrianCD101/react-native-nitro-file-manager/blob/main/LICENSE)

The full documentation is at **[adriancd101.github.io/react-native-nitro-file-manager](https://adriancd101.github.io/react-native-nitro-file-manager/)**.

## Requirements

- **React Native** 0.87+ (New Architecture) and `react-native-nitro-modules` 0.37.2+ (tested on
  RN 0.89.1 / Nitro 0.37.2).
- **iOS:** Xcode 26+, your RN release's minimum iOS version. Bundles `PrivacyInfo.xcprivacy`
  ([iOS privacy manifest](https://adriancd101.github.io/react-native-nitro-file-manager/docs/platform-notes/#ios-privacy-manifest)).
  Needs CocoaPods: Swift Package Manager, the default in new React Native 0.89 apps, is not
  supported yet. Create the app with `--skip-spm`, or run `bunx react-native spm deinit` before
  `pod install`.
- **Android:** `minSdkVersion` 23, `compileSdk` 33+ (for `androidx.activity` 1.7.0+ photo picker).
  Feature API floors:
  - `FileSystem.publish` and `Gallery.save`: API 29+ (`FileSystem.supportsPublish`,
    `Gallery.supportsSave`).
  - `Network.backgroundDownload` and `Network.backgroundUpload`: API 34+
    (`Network.supportsBackgroundDownloads`, `Network.supportsBackgroundUploads`).
- **Streams:** `File.readableStream()` and `File.writableStream()` require a WHATWG streams
  polyfill ([Streams](https://adriancd101.github.io/react-native-nitro-file-manager/docs/files/#streams)).

## Installation

```bash
bun add react-native-nitro-file-manager react-native-nitro-modules
cd ios && pod install
```

Both platforms autolink with no manual registration.

- **Android manifest (merged automatically):** adds `INTERNET`, `RUN_USER_INITIATED_JOBS`,
  `ACCESS_NETWORK_STATE`, two non-exported `FileProvider` entries, a `<queries>` element for
  `Sharing.openWith()`, and a disabled `com.google.android.gms.metadata.ModuleDependencies` service
  for Google Play's Android 4.4–10 photo picker backport (remove with `tools:node="remove"` if
  unwanted).
- **Optional host setup:**
  - `FileSystem.publish` on iOS: add `Info.plist` keys ([Publish](https://adriancd101.github.io/react-native-nitro-file-manager/docs/publish/)).
  - `Gallery.save` on iOS: add `NSPhotoLibraryAddUsageDescription`, plus `NSPhotoLibraryUsageDescription` for `ios.album` ([Gallery](https://adriancd101.github.io/react-native-nitro-file-manager/docs/gallery/)).
  - iOS App Groups: list IDs in `Info.plist` ([iOS shared containers](https://adriancd101.github.io/react-native-nitro-file-manager/docs/platform-notes/#ios-shared-containers)).
  - Background transfers: forward iOS background session events and request Android
    `POST_NOTIFICATIONS` ([Network](https://adriancd101.github.io/react-native-nitro-file-manager/docs/network/#background-setup)).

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

## Documentation

- [Introduction](https://adriancd101.github.io/react-native-nitro-file-manager/docs/): the exports, and the three rules that hold everywhere.
- [Installation](https://adriancd101.github.io/react-native-nitro-file-manager/docs/installation/): what the library needs, and how to add it to an app.
- [Quick start](https://adriancd101.github.io/react-native-nitro-file-manager/docs/quick-start/): create a folder, write a file, then list, copy, rename and move it.
- [Storage locations](https://adriancd101.github.io/react-native-nitro-file-manager/docs/storage-locations/): the app's directories on iOS and Android.
- [Files](https://adriancd101.github.io/react-native-nitro-file-manager/docs/files/): read, write, hash and stream a file, or open a handle for chunked access.
- [Directories](https://adriancd101.github.io/react-native-nitro-file-manager/docs/directories/): create, list and measure folders, picked folders included.
- [Watching](https://adriancd101.github.io/react-native-nitro-file-manager/docs/watching/): observe a file or a folder for changes.
- [Paths](https://adriancd101.github.io/react-native-nitro-file-manager/docs/paths/): pure string helpers for paths and URIs.
- [Errors](https://adriancd101.github.io/react-native-nitro-file-manager/docs/errors/): the one error type every operation throws or rejects with, and its codes.
- [Publish](https://adriancd101.github.io/react-native-nitro-file-manager/docs/publish/): put a copy in the system file browser without a chooser.
- [Pickers](https://adriancd101.github.io/react-native-nitro-file-manager/docs/pickers/): system choosers for files, folders, photos and videos, exporting a copy, and keeping access.
- [Sharing](https://adriancd101.github.io/react-native-nitro-file-manager/docs/sharing/): the system share sheet, and opening a file in another app.
- [Gallery](https://adriancd101.github.io/react-native-nitro-file-manager/docs/gallery/): save images and videos to the media library.
- [Network](https://adriancd101.github.io/react-native-nitro-file-manager/docs/network/): downloads and uploads over plain HTTP, resumable and in the background.
- [Platform notes](https://adriancd101.github.io/react-native-nitro-file-manager/docs/platform-notes/): URI rules, Android schemes, app-specific storage, iOS shared containers and the privacy manifest.
- [Testing with Jest](https://adriancd101.github.io/react-native-nitro-file-manager/docs/testing/): the opt-in mock, its defaults, and how to keep tests isolated.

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
