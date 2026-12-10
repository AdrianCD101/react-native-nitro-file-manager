/**
 * The app's read/write media-library authorization, which `GalleryTestHooks` needs and
 * `Gallery.save` never asks for. Android needs no grant for its own rows and reports `authorized`.
 */
export type GalleryReadAuthorization =
  | "notDetermined"
  | "restricted"
  | "denied"
  | "authorized"
  | "limited";
