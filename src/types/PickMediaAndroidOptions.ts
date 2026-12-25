// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { PickMediaOptions } from "./PickMediaOptions";

/**
 * Android-only settings for {@linkcode PickMediaOptions.android}. iOS ignores them.
 * @see {@linkcode PickMediaOptions.android}
 */
export interface PickMediaAndroidOptions {
  /**
   * Ask the system photo picker to keep the location in the picked copies, for
   * {@linkcode File.captureLocation} to read. The picker may ask the person first, and they can
   * decline. Then, and on a device whose picker does not support this, the pick works as usual and
   * the copies have no location. No permission is needed. iOS needs no such request: its picker
   * keeps the location unless the person turns it off.
   * @default false
   */
  requestLocation?: boolean;
}
