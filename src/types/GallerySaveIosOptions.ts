// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { GallerySaveAndroidOptions } from "./GallerySaveAndroidOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { GallerySaveOptions } from "./GallerySaveOptions";

/**
 * iOS-only settings for {@linkcode GallerySaveOptions.ios}. Android checks the values the same way,
 * then ignores them.
 * @see {@linkcode GallerySaveOptions.ios}
 */
export interface GallerySaveIosOptions {
  /**
   * The Photos album to save into: the user's album with this exact title, created when missing.
   * Needs `NSPhotoLibraryUsageDescription` and asks for full library access instead of add-only.
   * Limited access also works, since the app can always use albums it created; an album the user
   * made with this title is then invisible, so a second one is created. On Android, use
   * {@linkcode GallerySaveAndroidOptions.album}.
   *
   * A title that is empty or holds control characters rejects `invalidArgument` on both platforms
   * before permission is requested.
   */
  album?: string;
}
