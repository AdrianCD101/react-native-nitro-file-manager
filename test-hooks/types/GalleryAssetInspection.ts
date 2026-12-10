import type { GalleryMediaKind } from "./GalleryMediaKind";

/** What the media library reports for an identifier `Gallery.save` returned. */
export interface GalleryAssetInspection {
  found: boolean;
  /** `other` when not found. */
  mediaKind: GalleryMediaKind;
  /** Pixel dimensions; zero when not found. */
  pixelWidth: number;
  pixelHeight: number;
  /** Seconds; zero for an image or when not found. */
  durationSeconds: number;
  /** Whether the stored bytes decode: a playable video, or image data. `false` when not found. */
  decodable: boolean;
  /** Android only: MediaStore `RELATIVE_PATH`, e.g. `Pictures/MyApp/`; undefined when not found. */
  relativePath?: string;
}
