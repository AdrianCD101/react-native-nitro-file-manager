/**
 * Splits a URI such as `file:///cache/a.txt` into its `scheme://authority`
 * prefix and its path, decodes an encoded path for name results, and encodes
 * plain names with the same RFC 3986 path set as the native code, so a URI
 * built here is spelled exactly like the `uri` of an entry.
 */

export interface SplitUri {
  /** `scheme://authority`, without a trailing slash. */
  prefix: string;
  /** The percent-encoded path, starting with `/`, or empty when the URI has none. */
  encodedPath: string;
}

const URI_PATTERN = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*)(\/.*)?$/s;

/** Split a URI, or return `undefined` for a plain path. */
export function splitUri(value: string): SplitUri | undefined {
  const match = URI_PATTERN.exec(value);

  if (match === null) {
    return undefined;
  }

  return { prefix: match[1] ?? "", encodedPath: match[2] ?? "" };
}

/**
 * Decode percent escapes once. An encoded slash or NUL stays encoded so it
 * cannot change the path structure; a malformed escape leaves the path as is.
 */
export function decodePath(encodedPath: string): string {
  const guarded = encodedPath.replaceAll(/%(2[fF]|00)/g, "%25$1");

  try {
    return decodeURIComponent(guarded);
  } catch {
    return encodedPath;
  }
}

/** RFC 3986 pchar minus `;` plus `/`, the set both native encoders leave unescaped. */
const PATH_ALLOWED = /^[A-Za-z0-9\-._~!$&'()*+,:=@/]$/;

/**
 * Percent-encode every byte outside the allowed path set with uppercase hex.
 * Every character `encodeURIComponent` leaves alone is in the allowed set, so
 * it only ever runs on characters that must be encoded.
 */
export function encodePath(path: string): string {
  let output = "";

  for (const character of path) {
    output += PATH_ALLOWED.test(character) ? character : encodeURIComponent(character);
  }

  return output;
}
