// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";

/**
 * When a photo was taken, as {@linkcode File.captureDate} reads it from the file's EXIF
 * `DateTimeOriginal`. `offset` and `epochMs` are both set or both `undefined`: a time recorded
 * without its UTC offset names no instant, so it is never read as UTC.
 */
export type CaptureDate =
  | {
      /** The camera's wall-clock time, `YYYY-MM-DDTHH:mm:ss`. */
      readonly local: string;
      /** The UTC offset the camera recorded with it, `+HH:MM` or `-HH:MM`. */
      readonly offset: string;
      /** The instant `local` and `offset` name, in milliseconds since the Unix epoch. */
      readonly epochMs: number;
    }
  | {
      /** The camera's wall-clock time, `YYYY-MM-DDTHH:mm:ss`, in a zone the file doesn't record. */
      readonly local: string;
      /** The file records no UTC offset. */
      readonly offset: undefined;
      /** Unknown, as the file records no UTC offset. */
      readonly epochMs: undefined;
    };
