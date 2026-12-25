# Capture locations come from the file's own EXIF

`File.captureLocation()` reads where a photo was taken from the file's own EXIF GPS coordinates, on the same terms as `File.captureDate()` (ADR-0045): any `File`, no permission, and absence rather than failure for a file without them. The library never asks for a permission to recover a location the system removed. Android's photo picker removes it from every pick unless the app requests it, which `android.requestLocation` does on Android 13 and later with SDK Extensions 23; the picker then leaves the choice to the person.

## Considered options

- **`ACCESS_MEDIA_LOCATION` with `MediaStore.setRequireOriginal`, or `PHAsset.location`:** both need a permission and media-library access, which the pickers avoid (ADR-0043).
- **Requesting the location on every Android pick:** the picker can put a question to the person, so an app that never reads the location would show it for nothing.
- **A `supports*` flag, or rejecting `unsupported` (ADR-0029):** the person can decline on a device that supports the request, so an app has to handle a photo without a location either way. An unsupported request is therefore a pick without a location, as a declined one is.
- **One `exif()` method for the date, the location and more:** it hands callers raw tags to parse, and the platforms read different sets of them.
- **Altitude, accuracy and direction:** left out until an app needs them, as adding a field is not breaking.
- **Rejecting unusable coordinates:** the caller can do nothing about them, so they are absence, as an impossible capture date is.

## Consequences

- **Differs by source, not by platform (ADR-0029):** both platforms read any file that records a location, such as a download or the app's own camera capture. Only picked photos differ, because each system photo picker decides what its copy keeps.
- **The iOS picker's Location option:** iOS offers it only to an app without full library access, so picks in an app that uses `ios.album` (ADR-0044) always keep their location.
- **The Android request:** `MediaStore.EXTRA_REQUEST_LOCATION_METADATA_ACCESS` goes only on the system photo picker's intent, as a literal, since the constant needs compileSdk 37.1. Google Play's backport and the file chooser never get it.
- **`0, 0` is absence:** some cameras write zeros without a GPS fix, so a photo really taken at that point in the Gulf of Guinea resolves `undefined` too.
- **Unusual files follow each platform's reader:** ImageIO assumes north or east for a missing `N`/`S` or `E`/`W` reference and falls back to coordinates in XMP, where AndroidX `ExifInterface` finds no location. Both read a zero denominator as zero, so a photo with one such coordinate lands on the equator or the prime meridian. None of these has a real-app repro, so nothing guards against them.
- **The location stays in the file:** reading it removes nothing, so an app whose user declines to save the location still holds a copy that records it.

## Proof

- Jest asserts the checks on the coordinates (range, `0, 0`, not-a-number and infinite values, a place on the equator or the prime meridian), a native rejection, and a listed child read by index (`example/__tests__/unit/wrappers.test.ts`).
- Harness asserts the signed coordinates of a JPEG and a HEIC covering all four hemispheres (`undefined` for HEIC below Android API 28) and of a PNG, `undefined` for a photo without a location, with one coordinate, out of range or at `0, 0`, for an image without EXIF, a video and a text file, `notFound` for a missing file, and a listed child (`example/__tests__/fileSystem/captureLocation.harness.ts`).
- Jest asserts that both media picks pass `android.requestLocation` to native (`example/__tests__/unit/wrappers.test.ts`), and Harness that the system photo picker's intent carries the request only when it is on (`example/__tests__/picker/pickerMedia.android.harness.ts`).
- Untested: a missing hemisphere, a location only in XMP, a single zero-denominator coordinate, what each system photo picker's copy keeps (the AP-25 driver checks it by hand, with one JPEG), the Android file-chooser fallback, WebP, and camera photos from physical devices.
