/** Native resume options; the JS wrapper connects the signal and the progress callback. */
export interface ResumeDownloadRequest {
  url?: string;
  headers?: Record<string, string>;
}
