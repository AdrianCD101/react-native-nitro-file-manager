import { FileSystemError } from "../errors/FileSystemError";

/**
 * Reject a URI or entry name containing NUL before it reaches native code. iOS
 * rejects it natively; the Android bridge truncates the string at the first NUL,
 * which would silently address a different path.
 */
export function requireNoNul(value: string, what: string): void {
  if (value.includes("\u0000")) {
    throw new FileSystemError("invalidPath", `${what} cannot contain a NUL character`);
  }
}
