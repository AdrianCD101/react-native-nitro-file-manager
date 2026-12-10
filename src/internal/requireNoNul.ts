import { FileSystemError } from "../errors/FileSystemError";

/** The Android bridge truncates at NUL, which would silently address a different path. */
export function requireNoNul(value: string, what: string): void {
  if (value.includes("\u0000")) {
    throw new FileSystemError("invalidPath", `${what} cannot contain a NUL character`);
  }
}
