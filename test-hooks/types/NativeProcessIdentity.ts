/** One run of the native process. */
export interface NativeProcessIdentity {
  /** Random once per native process: a JS reload keeps it, a process restart replaces it. */
  id: string;
  /** The OS process id, for host tools such as `adb shell pidof`. PIDs are reused; compare `id`. */
  pid: number;
}
