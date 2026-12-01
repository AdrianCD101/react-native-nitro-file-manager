/**
 * Test-only. The app's read/write authorization for the media library, which
 * `GalleryTestHooks` needs to look assets up or delete them. `Gallery.save`
 * itself asks only for add-only access. Android needs no read grant for rows the
 * app created itself and always reports `authorized`.
 */
export type GalleryReadAuthorization =
  | "notDetermined"
  | "restricted"
  | "denied"
  | "authorized"
  | "limited";
