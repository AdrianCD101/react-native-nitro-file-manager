/** Test-only. One attachment the library handed the OS. */
export interface SharePresentationItem {
  /**
   * The staged file name the recipient sees (a share's attachment, or the opened file's
   * name). Android `open` reports the last path segment of the content URI.
   */
  name: string;
  /**
   * The MIME type the library declared for this item. iOS `open` reports the uniform type
   * identifier instead, and an iOS share attachment with no known type omits it.
   */
  mimeType?: string;
}
