# "Open with" uses the original file

`Sharing.openWith()` hands the original file to the other app. It makes no copy, unlike `share()`. The caller must keep the file in place for as long as the other app may need it, even after the Promise resolves (decided 2026-09-18). The library keeping its access does not stop the file from being deleted, changed or revoked. The reason was not recorded.

## Proof

- A one-off AS-18 run opened the fixture PDF on iOS 27.2 and Android API 37. On iOS, LLDB showed that `UIDocumentInteractionController` received the original file URL. On Android, `dumpsys activity permissions` showed that the PDF viewer received a read grant for the original file's `contentUri()`. On both platforms the share-cache entries and the original SHA-256 were unchanged during and after the open.
- Jest checks that the JS wrapper passes the original file to the native layer (`example/__tests__/unit/wrappers.test.ts`).
- On iOS, Harness has a seam refuse the open-in menu after the library handed it the file, and asserts that the menu was given the original's name, that no batch was made in the share cache, that the cache's contents did not change, and that the original's URI and bytes are as they were (`example/__tests__/sharing/shareErrorPaths.ios.harness.ts`).
- Untested: the same on Android in a saved test. Harness cannot dismiss a real chooser there and no seam refuses an open, so only the AS-18 run above covers it.
