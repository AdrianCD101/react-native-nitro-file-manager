// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { FileSystemFactory } from "../FileSystemFactory";

/** Options for {@linkcode FileSystemFactory.publish}. */
export interface PublishOptions {
  /**
   * Filename. One path segment, up to 231 UTF-8 bytes. The limit is below `folder`'s because
   * Android first writes the copy under a pending name that needs 24 more bytes.
   * @default The source file's basename.
   */
  name?: string;
  /**
   * One subfolder below Downloads (Android) or Documents (iOS). One path segment, up to 255
   * UTF-8 bytes.
   */
  folder?: string;
  /**
   * Abort unfinished copying with a `cancelled` FileSystemError. A cancelled
   * publish removes its partial copy. Native completion wins against a later
   * abort: an abort after the destination is written cannot undo it.
   */
  signal?: AbortSignal;
}
