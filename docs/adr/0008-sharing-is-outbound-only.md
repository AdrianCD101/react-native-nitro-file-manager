# Sharing only sends files out

`Sharing` sends existing files out of the app. This replaces an earlier proposal. Each thing left out, and why:

- **Inbound sharing:** needs a share extension, App Groups and intent filters, build tooling this library does not have. In Expo it is about 80% of the sharing package.
- **Availability check:** both platforms always have a share sheet.
- **MIME override:** `File.type` already gives the type.
- **Title:** iOS mostly ignores it.
- **Public anchor:** a UI-scope choice. Nitro could carry a rectangle; iPad uses a bottom-centre anchor instead.
- **Chosen target app:** iOS cannot aim the share sheet at one app, and ADR-0029 leaves out what one platform cannot honour.
- **Text-only or link-only payloads, file name override, public cache API:** the reason was not recorded.
