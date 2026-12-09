# Features left out on purpose

This library intentionally keeps its public API focused on the modern `File` / `Directory` model across iOS and Android rather than mirroring every feature of Expo FileSystem, RNFS, or platform-specific media APIs. Module-specific scope limits live in ADR-0008 (Sharing) and ADR-0024 (Network); the remaining cross-cutting exclusions are recorded below so they are not re-proposed without revisiting their trade-offs.

## Considered options

- **Expo's legacy functional API:** this library borrows ideas from Expo's object-oriented `File` / `Directory` API rather than acting as a drop-in legacy replacement.
- **Alternative API shapes from other libraries:** single `write(content, { encoding })`, an `md5` getter, segment-joining constructors, `{ result, canceled }` pick results (dismissal resolves `undefined` or `[]`), and RNFS's `originalFilepath` (sync twins are ADR-0026; `parentUri` is ADR-0028).
- **`sha224`, `sha384`, and `Blob` interop:** bytes stay `ArrayBuffer`, keeping the hash and binary surface minimal.
- **`temporaryDirectory`:** on Android it aliases `cacheDirectory`, and on iOS it would introduce a third short-lived location.
- **iOS albums in `Gallery.save()`:** an iOS album needs full media-library read/write permission, where saving needs only add access. Android's album costs no permission, so it is `android.album` (ADR-0029): one `Pictures/<album>/` folder for images and videos, which gallery apps show as one album.
- **Copying media-library assets by ID:** reading an asset returned by `Gallery.save()` requires media-library read permission, which this library avoids; `Picker.pickMediaFile()` reaches the same items with no permission (ADR-0043).
- **Android `res/raw` access and POSIX `mode`:** low value and not modelled uniformly across the library's backends.

## Proof

- Harness asserts that `android.album` puts an image and a video in `Pictures/<album>/`, and that without it they go to `Pictures/` and `Movies/` (`example/__tests__/gallery/gallery.android.harness.ts`).
- Untested: that gallery apps show one album for a `Pictures/<album>/` folder holding both images and videos.
