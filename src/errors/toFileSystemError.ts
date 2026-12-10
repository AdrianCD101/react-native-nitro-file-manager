import { FILE_SYSTEM_ERROR_CODES } from "../types/FileSystemErrorCode";
import type { FileSystemErrorCode } from "../types/FileSystemErrorCode";
import { FileSystemError } from "./FileSystemError";

// The runtime may prefix native `"<code>: <detail>"` text, and Android's Nitro appends the JVM
// stack trace on later lines: match the code anywhere and keep the first line as the detail.
const CODE_PREFIX = new RegExp(`\\b(${FILE_SYSTEM_ERROR_CODES.join("|")}): `);

/**
 * Convert a native failure into a {@linkcode FileSystemError}, preserving the original cause.
 * `transfer` carries the HTTP status and resume data a failed transfer recorded natively.
 */
export function toFileSystemError(
  cause: unknown,
  transfer?: { status?: number; resumeData?: string },
): FileSystemError {
  if (cause instanceof FileSystemError) {
    return cause;
  }

  const message = cause instanceof Error ? cause.message : String(cause);
  const match = CODE_PREFIX.exec(message);

  const code: FileSystemErrorCode | undefined =
    match === null
      ? undefined
      : FILE_SYSTEM_ERROR_CODES.find((candidate) => candidate === match[1]);

  if (match === null || code === undefined) {
    return new FileSystemError("unknown", message, { ...transfer, cause });
  }

  const detail = message.slice(match.index + match[0].length);
  const lineEnd = detail.indexOf("\n");

  return new FileSystemError(code, lineEnd === -1 ? detail : detail.slice(0, lineEnd), {
    ...transfer,
    cause,
  });
}
