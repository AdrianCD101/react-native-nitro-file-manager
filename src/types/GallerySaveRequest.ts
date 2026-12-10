/** Internal save settings for the native Gallery; callers pass GallerySaveOptions. */
export interface GallerySaveRequest {
  /**
   * The album folder below `Pictures/` on Android, already checked as one folder name. iOS
   * ignores it.
   */
  androidAlbum?: string;
  /** The Photos album title on iOS, already checked. Android ignores it. */
  iosAlbum?: string;
}
