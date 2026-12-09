# Sharing only sends files out

`Sharing` sends existing files out of the app through the system share sheet and open-with menu, with no inbound share target. Inbound sharing requires iOS share extensions, App Groups, and Android intent filters—build-time native tooling this file-system library does not own. UI positioning and platform-specific options stay out to keep the API small and cross-platform, except `ios.excludedActivityTypes`, which hides activities from the iOS share sheet under the `ios` namespace ADR-0029 allows (Android validates it, then ignores it).

## Considered options

- **Inbound sharing:** needs share extensions, App Groups, and intent filters beyond this library's scope.
- **Public anchor:** Nitro could pass a rectangle, but keeping UI coordinates out of the API lets iPad use a fixed bottom-centre anchor instead.
- **Chooser title, even as `android.title`:** from Android 10 the stock share sheet drops the `Intent.createChooser` title when the shared intent is `ACTION_SEND` or `ACTION_SEND_MULTIPLE`, which every share is. A title on the shared intent shows only in a text-only preview, which a file share never gets. iOS has no title. The option would do nothing on most devices (ADR-0029).
- **Chosen target app & QuickLook in-app preview:** iOS cannot target one app, and QuickLook has no Android equivalent (ADR-0029).
- **Availability check & MIME override:** both platforms always have a share sheet, and `File.type` already supplies the MIME type.
- **Text/link payloads & filename overrides:** omitted to keep `Sharing` scoped to existing files.

## Proof

- Harness asserts that iOS hands `ios.excludedActivityTypes` to the share sheet in request order, that an empty list excludes nothing, and that Android records none (`example/__tests__/sharing/sharePresentation.harness.ts`).
- Jest asserts that a non-array list, or a blank, NUL-bearing, non-string or missing entry, rejects `invalidArgument` before any native call (`example/__tests__/unit/wrappers.test.ts`).
- Untested: that the iOS sheet hides an excluded activity; the AS-23 driver (`example/src/sharing/SharingExcludedActivityChecksScreen.tsx`) shares with and without Print excluded for a real-sheet check.
