// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";

/** Where a photo was taken, as {@linkcode File.captureLocation} reads it from the file's EXIF. */
export interface CaptureLocation {
  /** Signed decimal degrees from `-90` to `90`; south is negative. */
  readonly latitude: number;

  /** Signed decimal degrees from `-180` to `180`; west is negative. */
  readonly longitude: number;
}
