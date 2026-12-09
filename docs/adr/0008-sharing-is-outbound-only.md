# Sharing only sends files out

`Sharing` sends existing files out of the app through the system share sheet and open-with menu, with no inbound share target. Inbound sharing requires iOS share extensions, App Groups, and Android intent filters—build-time native tooling this file-system library does not own. Platform-specific sharing options and UI positioning also stay out to keep the API small and cross-platform (ADR-0029).

## Considered options

- **Inbound sharing:** needs share extensions, App Groups, and intent filters beyond this library's scope.
- **Public anchor:** Nitro could pass a rectangle, but keeping UI coordinates out of the API lets iPad use a fixed bottom-centre anchor instead.
- **Platform-only options (title, chosen target app, iOS `excludedActivityTypes`, QuickLook in-app preview):** iOS ignores titles and cannot target one app, while `excludedActivityTypes` and QuickLook have no Android equivalent (ADR-0029).
- **Availability check & MIME override:** both platforms always have a share sheet, and `File.type` already supplies the MIME type.
- **Text/link payloads & filename overrides:** omitted to keep `Sharing` scoped to existing files.
