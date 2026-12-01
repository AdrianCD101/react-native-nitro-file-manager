/** Native background download options; the JS wrapper connects the signal and the progress callback. */
export interface BackgroundDownloadRequest {
  id: string;
  headers?: Record<string, string>;
  overwrite?: boolean;
  allowMetered?: boolean;
}
