// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { GalleryClient } from "../GalleryClient";
import type { GallerySaveAndroidOptions } from "./GallerySaveAndroidOptions";
import type { GallerySaveIosOptions } from "./GallerySaveIosOptions";

/** Settings for {@linkcode GalleryClient.save}. */
export interface GallerySaveOptions {
  /**
   * Android-only settings, such as the album to save into. iOS checks the values the same way,
   * then ignores them.
   * @see {@linkcode GallerySaveAndroidOptions}
   */
  android?: GallerySaveAndroidOptions;
  /**
   * iOS-only settings, such as the album to save into. Android checks the values the same way,
   * then ignores them.
   * @see {@linkcode GallerySaveIosOptions}
   */
  ios?: GallerySaveIosOptions;
}
