import type { GalleryMediaKind } from "./GalleryMediaKind";

/**
 * Test-only. What the media library reports for one identifier `Gallery.save`
 * returned, read through `GalleryTestHooks.inspectAsset`.
 */
export interface GalleryAssetInspection {
  /** Whether the library still holds an asset with that identifier. */
  found: boolean;
  /** `other` when not found. */
  mediaKind: GalleryMediaKind;
  /** Pixel dimensions; zero when not found. */
  pixelWidth: number;
  pixelHeight: number;
  /** Seconds; zero for an image or when not found. */
  durationSeconds: number;
  /**
   * Whether the stored bytes decode: for a video, the library handed back a playable
   * asset; for an image, it handed back image data. `false` when not found.
   */
  decodable: boolean;
  /**
   * Android only: the asset's MediaStore `RELATIVE_PATH`, such as `Pictures/MyApp/`. Undefined
   * when not found, and always on iOS.
   */
  relativePath?: string;
}
