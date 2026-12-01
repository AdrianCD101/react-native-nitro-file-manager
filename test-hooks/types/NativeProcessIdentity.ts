/** Test-only. One run of the native process, as `PickerTestHooks.nativeProcess` reports it. */
export interface NativeProcessIdentity {
  /**
   * Chosen at random once per native process. A React runtime reload keeps it; a process
   * restart replaces it, so it proves a real native restart where a JS reload cannot.
   */
  id: string;
  /** The OS process id, for matching host tools such as `adb shell pidof`. PIDs can be reused, so compare `id`. */
  pid: number;
}
