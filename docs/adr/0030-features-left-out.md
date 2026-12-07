# Features left out on purpose

These were considered and left out before ADRs. What Sharing leaves out is ADR-0008; network scope is ADR-0024; picking from the media library is ADR-0043.

- **Expo's legacy functional API.** The library takes ideas from Expo's new `File` / `Directory` API and is not a drop-in replacement for it.
- **`sha224` and `sha384` hashes, and `Blob` interop** (declined 2026-10-03). Bytes stay `ArrayBuffer`.
- **Shapes other libraries use:** `*Sync` twins (ADR-0026), a single `write(content, { encoding })`, an `md5` getter, `parentDirectory` objects (ADR-0028), constructors that join path segments, `{ result, canceled }` pick results (a dismissed picker resolves `undefined` or `[]`), and RNFS's `originalFilepath`.
- **`temporaryDirectory`:** on Android it is the cache directory, and on iOS it would be a third short-lived location.
- **Gallery albums:** free on Android through `RELATIVE_PATH`, but on iOS they need full Photos access, so the permission cost would differ by platform.
- **iOS-only `excludedActivityTypes`, and in-app preview** (QuickLook has no Android equal): each would work on one platform only (ADR-0029).
- **Android `res/raw` access and POSIX `mode`:** low value; neither Expo nor this library's backends model them.
- **Windows:** the library targets iOS and Android only.
- **Media library asset copies** (decided 2026-12-07): copying an item by its identifier, such as one `Gallery.save` returned, needs read access to the media library, which the library never asks for. `Picker.pickMediaFile()` reaches the same items with no permission (ADR-0043).
