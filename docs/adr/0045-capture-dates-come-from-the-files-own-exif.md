# Capture dates come from the file's own EXIF

`File.captureDate()` reads when a photo was taken from the file's own bytes: EXIF `DateTimeOriginal` with its `OffsetTimeOriginal` UTC offset, through ImageIO on iOS and AndroidX `ExifInterface` on Android. Native code returns the two raw strings and JS parses them once, so the same bytes give the same answer on both platforms. Reading the file needs no permission and works on any `File`, a picked **Import** included, which is the case that asked for it: grouping a batch of picked photos by when they were taken. A time without an offset names no instant, so `epochMs` is set only with `offset` and nothing is read as UTC.

## Considered options

- **A picker option returning `{ file, capturedAt }`:** it ties EXIF reading to one pick method, changes the pick result's type through an option, and leaves files from `pickFiles`, downloads and listings without a reader.
- **`PHAsset.creationDate` or MediaStore `DATE_TAKEN`:** iOS needs the asset identifier, which PHPicker returns only with the library access this library avoids (ADR-0043); Android's photo picker serves `DATE_TAKEN` only from Android 13, as epoch milliseconds in a zone MediaStore picks, and the Google Play backport and the file-chooser fallback do not serve it.
- **Falling back to `DateTime` (IFD0):** editors rewrite it on save, so it can be the edit time rather than the capture time.
- **A JS EXIF parser over `bytes()`:** it reads the whole file into JS and needs a HEIC parser in the bundle.
- **A sync method:** EXIF can follow the image data in PNG and WebP, so the cost scales with file size (ADR-0026).

## Consequences

- **Android dependency:** the library adds `androidx.exifinterface` 1.4.2 (minCompileSdk 34), which Android's reference recommends over the framework class.
- **HEIC on Android:** AndroidX reads HEIC from API 28 only, so on older devices a HEIC file resolves `undefined`.
- **Absence, not failure:** a file the platform reader cannot parse as an image, a video included, resolves `undefined`, as does a zeroed, blank or impossible date; a malformed offset leaves the date without one. A missing file rejects `notFound`.
- **Whole seconds:** `SubSecTimeOriginal` is not read.

## Proof

- Jest asserts the parsing: an offset and the instant it names, no offset, zeroed, blank, impossible and ISO-formatted dates, malformed offsets, a native rejection, and a listed child read by index (`example/__tests__/unit/wrappers.test.ts`).
- Harness asserts the dates read from a JPEG with and without an offset and from a HEIC, `undefined` for a PNG without EXIF and for a text file, `notFound` for a missing file, and a listed child (`example/__tests__/fileSystem/captureDate.harness.ts`).
- Untested by a saved Argent test: that the system photo picker's copy keeps `DateTimeOriginal` and `OffsetTimeOriginal`. The AP-25 driver showed it does on an iOS 27.2 simulator and an Android API 37 emulator.
- Untested: HEIC below Android API 28, and camera photos from physical devices.
