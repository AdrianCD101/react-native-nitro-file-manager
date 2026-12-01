import { FileSystemError } from "../errors/FileSystemError";

/**
 * The stream methods build WHATWG streams from the global constructors. React
 * Native does not ship them, so callers install a polyfill such as
 * `web-streams-polyfill` before the first stream is created.
 */
export function ensureReadableStream(): void {
  if (typeof ReadableStream === "undefined") {
    throw new FileSystemError("unknown", missing("ReadableStream"));
  }
}

export function ensureWritableStream(): void {
  if (typeof WritableStream === "undefined") {
    throw new FileSystemError("unknown", missing("WritableStream"));
  }
}

function missing(name: string): string {
  return `${name} is not available; install web-streams-polyfill and import 'web-streams-polyfill/polyfill' before using streams`;
}
