# Capture locations come from the file's own EXIF

`File.captureLocation()` reads where a photo was taken from the file's own EXIF GPS coordinates, on the same terms as `File.captureDate()` (ADR-0045): any `File`, no permission, and absence rather than failure for a file without them. The library never asks for more access to recover a location the system removed, so a photo picked on Android always resolves `undefined`; an app that needs the place there has to ask the user for it.

## Considered options

- **`ACCESS_MEDIA_LOCATION` with `MediaStore.setRequireOriginal`, or `PHAsset.location`:** both need a permission and media-library access, which the pickers avoid (ADR-0043).
- **One `exif()` method for the date, the location and more:** it hands callers raw tags to parse, and the platforms read different sets of them.
- **Altitude, accuracy and direction:** left out until an app needs them, as adding a field is not breaking.
- **Rejecting unusable coordinates:** the caller can do nothing about them, so they are absence, as an impossible capture date is.

## Consequences

- **Differs by source, not by platform (ADR-0029):** both platforms read any file that records a location, such as a download or the app's own camera capture. Only picked photos differ, because each system photo picker decides what its copy keeps.
- **The iOS picker's Location option:** iOS offers it only to an app without full library access, so picks in an app that uses `ios.album` (ADR-0044) always keep their location.
- **`0, 0` is absence:** some cameras write zeros without a GPS fix, so a photo really taken at that point in the Gulf of Guinea resolves `undefined` too.
- **Missing hemispheres:** ImageIO reads a coordinate without its `N`/`S` or `E`/`W` reference as north or east, while AndroidX `ExifInterface` finds no location. EXIF writers record both, so iOS does not guard against it.
- **The location stays in the file:** reading it removes nothing, so an app whose user declines to save the place still holds a copy that records it.

## Proof

- Jest asserts the checks on the coordinates (range, `0, 0`, not-a-number and infinite values, a place on the equator or the prime meridian), a native rejection, and a listed child read by index (`example/__tests__/unit/wrappers.test.ts`).
- Harness asserts the signed coordinates of a JPEG and a HEIC covering all four hemispheres (`undefined` for HEIC below Android API 28) and of a PNG, `undefined` for a photo without a location, with one coordinate, out of range or at `0, 0`, for an image without EXIF, a video and a text file, `notFound` for a missing file, and a listed child (`example/__tests__/fileSystem/captureLocation.harness.ts`).
- Untested: what each system photo picker's copy keeps (the AP-25 driver checks it by hand, with one JPEG), the Android file-chooser fallback, WebP, and camera photos from physical devices.
