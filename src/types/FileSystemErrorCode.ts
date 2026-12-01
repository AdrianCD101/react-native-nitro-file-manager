/**
 * Every {@linkcode FileSystemErrorCode} this release can report, in a stable order, for
 * validation, such as checking a code read back from storage. A minor release may add codes.
 * @see {@linkcode FileSystemErrorCode}
 */
export const FILE_SYSTEM_ERROR_CODES = [
  "notFound",
  "alreadyExists",
  "permissionDenied",
  "notADirectory",
  "isADirectory",
  "directoryNotEmpty",
  "unsupportedScheme",
  "invalidPath",
  "invalidArgument",
  "handleClosed",
  "ioError",
  "cancelled",
  "noHandler",
  "httpError",
  "networkError",
  "unsupported",
  "busy",
  "notForeground",
  "unknown",
] as const;

/**
 * Failure category of a filesystem operation, carried by `FileSystemError.code`.
 *
 * - `notFound`: the entry, or a parent it needs, does not exist.
 * - `alreadyExists`: creation or relocation would replace an entry without `overwrite`.
 * - `permissionDenied`: the location is read-only or the platform refused access.
 * - `notADirectory` / `isADirectory`: the entry at the location is the other kind.
 * - `directoryNotEmpty`: a folder the library was removing still held a child when the OS removed
 *   it, because something else added one meanwhile: during a directory `remove()`, or a `move`
 *   that replaces a folder or clears its source. An iOS file provider can report it too.
 * - `unsupportedScheme`: the URI scheme, or the requested object kind for it, is not supported.
 * - `invalidPath`: a malformed URI or an invalid entry name, including one containing NUL.
 * - `invalidArgument`: an out-of-range offset or length, malformed base64, a foreign object, or an impossible relocation.
 * - `handleClosed`: a byte operation on a closed `FileHandle`.
 * - `ioError`: the operation started but the platform reported a failure, including invalid UTF-8.
 * - `cancelled`: an operation was aborted or its native runtime/host ended. Normal chooser dismissal resolves.
 * - `noHandler`: no installed app can open the file requested with `Sharing.openWith`.
 * - `httpError`: a download got a reply outside 2xx; `FileSystemError.status` holds its status.
 * - `networkError`: a transfer could not reach the server, or the connection failed mid-transfer.
 * - `unsupported`: this device cannot do it, such as a background download below Android 14 or a
 *   publish below Android 10 (API 29).
 * - `busy`: another chooser, share or open-with session holds the presentation gate; retry once
 *   it settles.
 * - `notForeground`: the app is not the foreground app; retry once `AppState` is `active`.
 * - `unknown`: the failure carried no recognizable code.
 *
 * The codes are camelCase identifiers for comparing in code, unlike the kebab-case option values
 * elsewhere in the API, such as `'read-write'`. Each code also prefixes the error's message.
 *
 * Minor releases may add codes, so give every `switch` on a code a `default` branch. Compare
 * codes, never messages: the message after the code is for people and may change.
 *
 * @see {@linkcode FILE_SYSTEM_ERROR_CODES}
 */
export type FileSystemErrorCode = (typeof FILE_SYSTEM_ERROR_CODES)[number];
