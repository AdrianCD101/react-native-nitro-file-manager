import { FileSystemError } from "../errors/FileSystemError";

/** React Native ships no WHATWG streams, so callers install a polyfill first. */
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
