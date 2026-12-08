import { FileSystemError } from "../errors/FileSystemError";
import type { FileSystemEntry } from "../FileSystemEntry";
import type { PathInfo } from "../types/PathInfo";
// oxlint-disable-next-line import/no-namespace -- each Paths method wraps the posix function of the same name
import * as posix from "./posixPath";
import { decodePath, encodePath, splitUri } from "./uri";

/** A path or URI string, or an entry whose `uri` is used. */
type PathLike = string | FileSystemEntry;

/** The path a `PathLike` names. JS callers can pass any value, so the shape is checked here. */
function pathOf(value: PathLike): string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Paths parses untyped caller input here, its one boundary
  const path = typeof value === "object" && value !== null ? value.uri : value;

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the same boundary: only a string is a path
  if (typeof path !== "string") {
    throw new FileSystemError(
      "invalidArgument",
      "Paths requires a string or an entry with a string uri",
    );
  }

  return path;
}

/**
 * The parsed form of a `PathLike`: a URI split into its `scheme://authority`
 * prefix and encoded path, or a plain path with an empty prefix. Structural
 * operations run on the encoded path so existing escapes keep their spelling;
 * only name results are decoded.
 */
interface Located {
  prefix: string;
  path: string;
  isUri: boolean;
}

/** `content://` in any letter case; URI schemes are case-insensitive. */
const CONTENT_SCHEME = /^content:/i;

function locate(value: PathLike): Located {
  const raw = pathOf(value);
  const split = splitUri(raw);

  if (split === undefined) {
    return { prefix: "", path: raw, isUri: false };
  }

  if (CONTENT_SCHEME.test(split.prefix)) {
    throw new FileSystemError(
      "unsupportedScheme",
      "Paths does not handle content:// URIs; a document's path is its provider's ID. Use the entry's basename and parentUri, or Directory.createFile to make a child",
    );
  }

  return {
    prefix: split.prefix,
    path: split.encodedPath === "" ? "/" : split.encodedPath,
    isUri: true,
  };
}

/** The path with its percent escapes decoded once, for name results. */
function decodedPathOf(located: Located): string {
  return located.isUri ? decodePath(located.path) : located.path;
}

/**
 * Pure string helpers for paths and URIs with POSIX semantics. Every helper
 * accepts a plain path, a URI such as `file:///` or `asset://`, or a `File` /
 * `Directory`, whose `uri` is used. A `content://` URI is not a path: its path is
 * a provider's document ID, so every helper throws `unsupportedScheme` for one.
 * Read a document's name from its `basename` and its parent from `parentUri`.
 *
 * A URI is handled by its path portion. Results that are URIs keep the
 * spelling of the input's percent escapes; new segments passed to
 * {@linkcode Paths.join} are plain names, encoded with the character set the
 * library uses for `uri`, so `Paths.join(directory, name)` equals the `uri` of
 * the entry created from it. Name results such as {@linkcode Paths.basename}
 * are decoded.
 *
 * Storage locations and disk space live on `FileSystem`.
 * @throws {FileSystemError} `invalidArgument` when a path input is neither a string nor an entry
 * with a string `uri`; `unsupportedScheme` for a `content://` URI or an entry with one.
 *
 * @example
 * const uri = Paths.join(FileSystem.documentDirectory, 'reports', 'q3 2026.pdf')
 * // 'file:///.../Documents/reports/q3%202026.pdf'
 * Paths.basename(uri) // 'q3 2026.pdf'
 * Paths.extname(uri) // '.pdf'
 * Paths.dirname(uri) // 'file:///.../Documents/reports/'
 */
export const Paths = {
  /**
   * Join path segments onto a base and normalize the result. Segments are plain
   * names or relative paths; `.` and `..` are resolved and a trailing slash on
   * the last segment is preserved, so `join(directory, 'sub/')` names a
   * directory. A URI base yields a URI.
   */
  join(base: PathLike, ...segments: Array<string>): string {
    const located = locate(base);
    const encoded = located.isUri ? segments.map(encodePath) : segments;

    return `${located.prefix}${posix.join(located.path, ...encoded)}`;
  },

  /**
   * The containing directory. For a URI the result is a directory URI ending in
   * `/`, equal to the entry's `parentUri`; the root is its own parent and a URI
   * without a path is the root. For a
   * plain path the result follows POSIX rules: no trailing slash, `.` for a bare name.
   */
  dirname(path: PathLike): string {
    const located = locate(path);
    const directory = posix.dirname(located.path);

    if (!located.isUri) {
      return directory;
    }

    return `${located.prefix}${directory === "/" ? directory : `${directory}/`}`;
  },

  /**
   * The final path component, decoded, ignoring a trailing slash. Equal to the
   * entry's `basename`.
   * @param suffix An extension such as `.txt` to strip when the name ends with it.
   */
  basename(path: PathLike, suffix?: string): string {
    return posix.basename(decodedPathOf(locate(path)), suffix);
  },

  /** The extension of the final component including its dot, or an empty string. */
  extname(path: PathLike): string {
    return posix.extname(decodedPathOf(locate(path)));
  },

  /**
   * Split a path into its components. For a URI the components describe the
   * path portion only; use {@linkcode Paths.dirname} for a parent URI.
   * @see {@linkcode PathInfo}
   */
  parse(path: PathLike): PathInfo {
    return posix.parse(decodedPathOf(locate(path)));
  },

  /** Resolve `.` and `..` and collapse repeated slashes, preserving a trailing slash. A URI yields a URI. */
  normalize(path: PathLike): string {
    const located = locate(path);

    return `${located.prefix}${posix.normalize(located.path)}`;
  },

  /**
   * The decoded relative path from `from` to `to`, such as `../images/a.png`,
   * or an empty string when they are equal. Both must be plain paths or URIs with the
   * same scheme and authority.
   * @throws {FileSystemError} `invalidArgument` when one is a URI and the other is not, or their prefixes differ.
   */
  relative(from: PathLike, to: PathLike): string {
    const source = locate(from);
    const target = locate(to);

    if (source.isUri !== target.isUri || source.prefix !== target.prefix) {
      throw new FileSystemError(
        "invalidArgument",
        "Paths.relative requires two plain paths or two URIs with the same scheme and authority",
      );
    }

    return posix.relative(decodedPathOf(source), decodedPathOf(target));
  },

  /** Whether the value is a URI or a path starting with `/`. */
  isAbsolute(path: PathLike): boolean {
    const located = locate(path);

    return located.isUri || posix.isAbsolute(located.path);
  },
} as const;
