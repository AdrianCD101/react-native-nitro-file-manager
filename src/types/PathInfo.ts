/**
 * The components of a path, as returned by `Paths.parse`. For a URI the
 * components describe its path portion; the scheme and authority are dropped.
 * `dir + '/' + base` reproduces the path except at the root, where `dir` is `/`.
 * @see {@linkcode Paths.parse}
 */
export interface PathInfo {
  /** `/` for an absolute path, otherwise empty. */
  root: string;
  /** The containing directory without a trailing slash, or empty for a bare name. */
  dir: string;
  /** The final component including its extension. */
  base: string;
  /** The extension including its leading dot, or empty. A leading dot alone is not an extension. */
  ext: string;
  /** The final component without its extension. */
  name: string;
}
