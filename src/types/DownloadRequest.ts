/** Native download options; the JS wrapper connects the signal and the progress callback. */
export interface DownloadRequest {
  headers?: Record<string, string>;
  overwrite?: boolean;
  resumable?: boolean;
}
