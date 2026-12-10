// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { GallerySaveIosOptions } from "./GallerySaveIosOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { GallerySaveOptions } from "./GallerySaveOptions";

/**
 * Android-only settings for {@linkcode GallerySaveOptions.android}. iOS checks the values the same
 * way, then ignores them.
 * @see {@linkcode GallerySaveOptions.android}
 */
export interface GallerySaveAndroidOptions {
  /**
   * The album to save into: the folder `Pictures/<album>/`, for images and videos alike, so
   * gallery apps show them as one album. The folder is created when missing. Omitted, images go to
   * `Pictures/` and videos to `Movies/`. On iOS, use {@linkcode GallerySaveIosOptions.album}.
   *
   * One folder name of at most 255 UTF-8 bytes: not `.` or `..`, and without `/`, `\` or control
   * characters. Otherwise the save rejects `invalidPath` on both platforms before permission is
   * requested.
   */
  album?: string;
}
