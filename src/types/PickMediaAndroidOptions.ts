// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { PickMediaOptions } from "./PickMediaOptions";

/**
 * Android-only settings for {@linkcode PickMediaOptions.android}. iOS checks the values the same
 * way, then ignores them.
 * @see {@linkcode PickMediaOptions.android}
 */
export interface PickMediaAndroidOptions {
  /**
   * Ask the system photo picker to keep the location in the imported photos, for
   * {@linkcode File.captureLocation} to read. The picker may ask the person first, and they can
   * decline. It needs Android 13 or later with SDK Extensions 23, which Google Play system
   * updates deliver, or API 37.1. On other devices, and after a decline, the pick works as usual and the
   * photos have no location. No permission is needed. iOS needs no such request: its picker keeps
   * the location unless the person turns it off.
   * @default false
   */
  requestLocation?: boolean;
}
