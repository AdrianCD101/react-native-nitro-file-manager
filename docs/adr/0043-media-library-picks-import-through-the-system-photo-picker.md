# Media library picks import through the system photo picker

`Picker.pickMediaFile()` and `pickMediaFiles()` let the user pick photos and videos from the media library through the system photo picker: Apple's on iOS, Android's on Android, with no permission on either (decided 2026-12-07). Until then ADR-0030 left this import out because a copy-mode pick already imports photos, but only Android's document chooser shows them. The iOS document chooser cannot browse Photos, so an iOS user had no way to pick a photo.

- **Always an import.** There is no `mode`. Without read access to the photo library, iOS hands over only a temporary copy, so open mode would work on Android alone (ADR-0029). Picks follow ADR-0004 and ADR-0007: the copies belong to the caller, and a multi-file pick publishes all of them or none.
- **Kinds, not MIME types.** `kinds` takes `'image'` and `'video'`. Left out or empty, it means both, as an empty `types` means no filter for `pickFiles`. Apple's photo picker cannot filter by MIME type, and Android has nothing like Apple's finer filters, such as Live Photos or screenshots.
- **`limit` is an upper bound.** Only `pickMediaFiles` takes it (`PickMediaFilesOptions`). It must be a whole number of 1 or more, else the call rejects `invalidArgument` before any UI, and `limit: 1` shows the single-choice picker. Above the device's maximum (unlimited on iOS; on Android read at runtime, 100 on stock Android) the maximum applies. On an Android device without the photo picker, the file chooser fallback cannot cap the count, so the library imports an unspecified `limit` of the selection.
- **Original bytes.** iOS asks for the current representation, so HEIC photos and HEVC videos arrive unconverted, as on Android. A Live Photo arrives as its still image. Location metadata stays as each OS provides it: Android removes it by default, and iOS keeps it.
- **No promised order.** iOS 15 and later can keep the order the user tapped, Android's photo picker only at newer system-update levels, and its file chooser fallback never.
- **`onImportStart(count)`** fires once, on both platforms, when the chooser closes with a selection and before the first copy. It never fires on dismissal. Apple's photo picker closes before any file loads, and an item stored only in iCloud downloads first, so without it an app cannot tell browsing from copying.
- **One failure fails the pick.** A file that cannot be loaded rejects the pick with `ioError`, carrying the platform's message, after the copies made so far are removed. The library sets no timeout: the caller aborts through `signal`, and the documented pattern starts its timer in `onImportStart`, so browsing time does not count.

## Considered options

- **Correct ADR-0030 and leave import out.** iOS would keep no way to pick from Photos.
- **`Gallery.pick()`.** `Gallery` has no presentation gate, cancellation or import staging, and two roots would hand out imports.
- **`pickPhoto()` and `pickPhotos()`.** These match both platforms' names for the screen, but `pickPhotos({ kinds: ['video'] })` reads wrong.
- **A new error code when the fallback returns more than `limit`.** The case is rare, and callers that did not handle the code would show a generic failure after the user had picked.
- **`ordered: true`.** It would have to reject where the device cannot keep the order, and callers would need a capability flag to know when to ask.
- **The most compatible representation on iOS (JPEG and H.264).** iOS converts on the fly, which is slow for video, and Android has no counterpart, so the formats would differ by platform.
- **Byte progress.** iOS reports an iCloud download as a fraction with no byte total. It can be added later without breaking anything.
- **Partial results, `{ files, failures }`.** They break all-or-none, and the result would no longer match `pickFiles`.
- **Android intents built by hand.** The library would have to copy androidx's availability logic, including the Google Play backport lookup, and keep it current.

## Consequences

- Android depends on `androidx.activity` 1.7.0 or later, the first stable release whose availability check finds the Google Play backport. Its AAR metadata requires apps to compile against SDK 33, and it sets no Android Gradle Plugin minimum. React Native's appcompat already brings 1.7.0. The library keeps its own launcher and uses only the contracts' `createIntent` and `parseResult`.
- The library's manifest carries the `com.google.android.gms.metadata.ModuleDependencies` service with `photopicker_activity:0:required` metadata, which makes Google Play install the photo picker backport on Android 4.4 to 10. Android 11 and 12 get the picker through system updates. An app can drop the entry with `tools:node="remove"`.
- The native spec types are `NitroFileManagerMediaKind` and `NitroFileManagerPickMediaRequest`, and the first is exported as `MediaKind`. Nitrogen 0.37 includes each generated header by its bare name, and VisionCamera already ships a `MediaType.hpp`. Existing spec types keep their names: a collision is fixed when one surfaces, until Nitro V1 qualifies the includes.
- Proof comes from a Harness hook that scripts the photo picker's selection on both platforms, one Argent test per platform for the real picker (ADR-0025), and an `AP-*` QA driver.

## Proof

- Jest asserts that `kinds` and `limit` are checked before any native call, that an empty `kinds`
  means both, and that native always gets an `onImportStart` listener
  (`example/__tests__/unit/wrappers.test.ts`), and that the library manifest carries the disabled,
  unexported `ModuleDependencies` entry (`example/__tests__/unit/androidManifest.test.ts`).
- The public-API type test asserts that only `pickMediaFiles` takes a `limit` and that media picks
  have no `mode` (`tests/types/public-api.ts`).
- `example/__tests__/picker/pickerMedia.harness.ts` covers scripted imports, dismissal, the
  limit, a kind that was not requested, a failed copy, an abort after `onImportStart`, and `busy`.
  `example/__tests__/picker/pickerMedia.android.harness.ts` covers the plain `content://` URI
  returned by the Android picker.
- `.argent/e2e/qa-pickers-media-import-ios.yaml` and
  `.argent/e2e/qa-pickers-media-import-android.yaml` prove that `pickMediaFile` opens the system
  photo picker and imports the chosen AP-24 PNG. iOS used `PHPickerViewController`;
  Android 17 used the platform picker (`com.google.android.photopicker`). On iOS the copy was
  `ap24-blue.png` (`image/png`), `onImportStart` reported one item, and staging was empty.
  Photos access was granted for iOS fixture setup and cleanup. The picker opened without a
  prompt, and Photos asked for confirmation when AP-24 deleted the fixture.
- Untested with the real picker: iOS presentation without a pre-existing Photos grant,
  HEIC and HEVC arriving unconverted, a Live Photo arriving as its still, aborting an iCloud
  download, the Google Play services backport, and the file chooser fallback's limit.
