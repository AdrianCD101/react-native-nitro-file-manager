# iOS albums are opt-in and need full library access

`Gallery.save` saves into an album only through a platform option: `android.album` is a `Pictures/<album>/` folder that costs no permission, while `ios.album` is a Photos album, which needs read/write library access where a plain save needs only add-only access, so the option keeps that bigger prompt visible and away from apps that just save. An iOS album is the user's album with that exact title, or one created in the same Photos change as the asset, and Limited access is accepted because iOS lets an app create, find and fill its own albums even with no photos selected.

## Considered options

- **No iOS albums:** an app that groups its photos, such as a field-report or editing app, then needs its own PhotoKit code on iOS while Android needs one option.
- **One top-level `album` for both platforms:** it would hide that the option changes the iOS permission prompt while costing nothing on Android (ADR-0029).
- **Reject under Limited access:** iOS lets the app create, find and fill its own albums under Limited access, also with no photos selected, so rejecting would refuse users who decline full access for no gain.
- **Store the created album's identifier:** it would follow renames, but adds stored state that Android's folder albums do not have.

## Consequences

- **Upgrade prompt:** after a plain save holds add-only access, the first album save shows iOS's upgrade prompt (Select Photos, Allow Full Access, Keep Add Only); any answer other than full or Limited access rejects `permissionDenied`.
- **Same title, two albums:** under Limited access an album the user made with the same title is invisible, so a second one is created; with full access the first such album in Photos' order is used.
- **One change per save:** the album is created and filled in the asset's Photos change, so a save Photos refuses leaves no album, and saves run one at a time, so concurrent saves with one title share one album.
- **Android folders:** `android.album` puts images and videos in one `Pictures/<album>/` folder, which gallery apps show as one album.

## Proof

- Jest asserts that `ios.album` reaches native beside `android.album` and that an empty, control-character or non-string title rejects `invalidArgument` before any native call (`example/__tests__/unit/wrappers.test.ts`); type tests assert there is no top-level `album` (`tests/types/public-api.ts`).
- Harness asserts that an image and a video saved with one `ios.album` land in a single album created on the first save, that a plain save stays out of it, that concurrent saves with one title make one album, and that undecodable bytes reject `ioError` with no album created (`example/__tests__/gallery/galleryPhotos.ios.harness.ts`). It also asserts that `android.album` puts an image and a video in `Pictures/<album>/`, and that no album or an iOS-only title keeps `Pictures/` and `Movies/` (`example/__tests__/gallery/gallery.android.harness.ts`).
- Argent asserts that an album save after add-only access shows the upgrade prompt and, allowed, saves into the album (`.argent/e2e/qa-gallery-album-upgrade-ios.yaml`), and that Limited access with no photos selected creates the album and finds it again (`.argent/e2e/qa-gallery-album-limited-ios.yaml`).
- Untested: a user-made album with the same title under Limited access, the Keep Add Only and Don't Allow answers to the album prompt, a missing `NSPhotoLibraryUsageDescription`, shared or smart albums with the title, and that gallery apps show one album for a `Pictures/<album>/` folder holding both images and videos.
