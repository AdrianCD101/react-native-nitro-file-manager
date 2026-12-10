/** One attachment the library handed the OS. */
export interface SharePresentationItem {
  /** The staged file name the recipient sees; Android `open` reports the URI's last segment. */
  name: string;
  /**
   * The declared MIME type. iOS `open` reports the uniform type identifier instead, and an iOS
   * share attachment with no known type omits it.
   */
  mimeType?: string;
}
