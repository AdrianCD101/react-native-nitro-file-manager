# Media library picks import through the system photo picker

`Picker.pickMediaFile()` and `Picker.pickMediaFiles()` import photos and videos from the media library through each platform's permissionless system photo picker (`PHPickerViewController` on iOS, Android Photo Picker via `androidx.activity` 1.7+). Because the iOS document chooser cannot browse the media library, a dedicated media picker is required to pick photos and videos on both platforms without requesting media-library read permission. Picks are always copy-mode imports filtered by `MediaKind` (`'image' | 'video'`) rather than MIME types, following ADR-0004 and ADR-0007 (caller owns imports; multi-file picks hand over all or none) and firing `onImportStart(count)` once browsing ends so apps can separate user browsing from iCloud or copy time.

## Considered options

- **`Gallery.pick()` or `pickPhoto()`/`pickPhotos()`:** `Gallery` lacks the presentation gate, cancellation, and staging, and `pickPhotos({ kinds: ['video'] })` reads awkwardly.
- **Open mode, MIME filters, or `ordered: true`:** iOS only provides temporary copies without media-library read permission and cannot filter by MIME; pick order is not reliably preserved across Android versions and fallbacks (ADR-0029).
- **Most-compatible iOS transcoding (JPEG/H.264):** slow for video and diverges from Android's unconverted bytes; requesting current representations delivers HEIC/HEVC unconverted on both platforms (Live Photos arrive as stills).
- **Partial results (`{ files, failures }`) or byte progress:** partial results break all-or-none import semantics (ADR-0007), and iOS iCloud downloads report a fraction without byte totals (byte progress stays additive).
- **Rejecting excess picks on Android's document-chooser fallback:** rare fallback path; importing an arbitrary `limit` items avoids failing after the user finishes picking.

## Consequences

- **OS-imposed limits:** pick order is unspecified, location metadata follows each OS default (Android strips unless `android.requestLocation` asks, iOS keeps; ADR-0046), `limit` caps at the device maximum (or an arbitrary `limit` items on Android's document-chooser fallback), and any item load failure rejects the whole pick with `ioError` after cleanup (ADR-0021; callers enforce timeouts via `signal` started in `onImportStart`).
- **Android dependency and manifest:** uses `androidx.activity` 1.7.0+ (already brought in by React Native's appcompat; compileSdk 33+) and merges `com.google.android.gms.metadata.ModuleDependencies` for Google Play's Android 4.4–10 photo-picker backport (removable with `tools:node="remove"`).
- **Prefixed Nitro spec types:** `NitroFileManagerMediaKind` and `NitroFileManagerPickMediaRequest` avoid bare C++ header collisions (ADR-0028).

## Proof

- Jest asserts `kinds`/`limit` validation, `onImportStart` wiring (`example/__tests__/unit/wrappers.test.ts`), and the Android `ModuleDependencies` manifest entry (`example/__tests__/unit/androidManifest.test.ts`); type tests assert `limit` is restricted to `pickMediaFiles` and `mode` is absent (`tests/types/public-api.ts`).
- Harness covers scripted media imports, dismissal, `limit`, wrong kind, failed copy, cancel after `onImportStart`, `busy` (`example/__tests__/picker/pickerMedia.harness.ts`), and plain Android `content://` URIs (`example/__tests__/picker/pickerMedia.android.harness.ts`).
- Argent asserts `pickMediaFile()` opens the real system photo picker and imports an image on both platforms (`.argent/e2e/qa-pickers-media-import-ios.yaml`, `.argent/e2e/qa-pickers-media-import-android.yaml`).
- Untested with the real picker: showing the iOS picker without a pre-existing media-library grant, unconverted HEIC/HEVC and Live Photo stills, cancelling an iCloud download, the Google Play backport, and the Android document-chooser fallback limit.
