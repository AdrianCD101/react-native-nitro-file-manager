import type { MediaKind } from "./MediaKind";
import type { PickMediaAndroidOptions } from "./PickMediaAndroidOptions";

/**
 * Options for `Picker.pickMediaFile`, and the base of {@linkcode PickMediaFilesOptions}.
 * Every pick from the media library imports a copy; there is no open mode.
 */
export interface PickMediaOptions {
  /**
   * The kinds the photo picker offers. Left out or empty, it offers photos and videos. Any value
   * other than `'image'` or `'video'` rejects `invalidArgument` before the picker opens.
   */
  kinds?: Array<MediaKind>;

  /**
   * Android-only settings, such as asking for a photo's location. iOS checks the values the same
   * way, then ignores them.
   * @see {@linkcode PickMediaAndroidOptions}
   */
  android?: PickMediaAndroidOptions;

  /**
   * Called once, with the number of files, when the picker closes with a selection and before the
   * first file is copied. The picker closes before files load, and an item stored only in iCloud
   * downloads first. Never called when the picker is dismissed.
   */
  onImportStart?: (count: number) => void;

  /**
   * Cancel picking or importing with a `cancelled` FileSystemError, as for `Picker.pickFiles`.
   * An already aborted signal shows no picker. Once copying has started, the abort rejects only
   * after the partial copies are removed. For a deadline that ignores browsing time, start the
   * timer in {@linkcode PickMediaOptions.onImportStart}.
   */
  signal?: AbortSignal;
}
