import type { PickMediaOptions } from "./PickMediaOptions";

/** Options for `Picker.pickMediaFiles`: those of {@linkcode PickMediaOptions}, plus a limit. */
export interface PickMediaFilesOptions extends PickMediaOptions {
  /**
   * The most files the user may choose: a whole number of 1 or more, else the call rejects
   * `invalidArgument` before the picker opens. `1` shows the single-choice picker. Left out, the
   * device's picker allows as many as it can: no limit on iOS, and on Android the photo picker's
   * maximum, which is 100 on stock Android. A limit above that maximum allows the maximum. On an
   * Android device without the photo picker, the file chooser fallback cannot cap the count, so
   * an unspecified `limit` of the selected files is imported.
   */
  limit?: number;
}
