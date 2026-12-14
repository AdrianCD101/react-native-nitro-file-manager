/** Internal bridge output: the raw EXIF strings behind `File.captureDate`, each absent when the file records none. */
export interface CaptureDateTags {
  dateTimeOriginal?: string;
  offsetTimeOriginal?: string;
}
