import type { FileSystemErrorCode } from "../types/FileSystemErrorCode";

/**
 * The error thrown or rejected by every filesystem operation in this library.
 * {@linkcode FileSystemError.code} classifies the failure; the message is
 * `"<code>: <detail>"`, so it reads the same in logs and in `code` checks.
 * The original platform error, when there was one, is the `cause`.
 *
 * @example
 * try {
 *   await file.text()
 * } catch (error) {
 *   if (error instanceof FileSystemError && error.code === 'notFound') {
 *     // create the file
 *   } else {
 *     throw error
 *   }
 * }
 */
export class FileSystemError extends Error {
  /** The failure category. */
  readonly code: FileSystemErrorCode;

  /** The underlying platform error, when the failure originated in native code. */
  readonly cause: unknown;

  /** The HTTP status of an `httpError`; undefined for every other failure. */
  readonly status: number | undefined;

  /**
   * Set when a resumable download stopped and kept its partial file. Pass it to
   * `Network.resumeDownload` to continue, or to `Network.discardResumeData` to delete the
   * partial file. Store it as it is; it is only valid on the platform that made it. It is not
   * encrypted and holds the original request's URL and headers, tokens included.
   */
  readonly resumeData: string | undefined;

  /**
   * Create an error whose message is `"<code>: <detail>"`.
   * @param code The failure category.
   * @param detail The human-readable message, without the code prefix.
   * @param options The underlying `cause`, as `new Error(message, { cause })` takes it, and a
   * failed transfer's HTTP `status` and `resumeData`.
   */
  constructor(
    code: FileSystemErrorCode,
    detail: string,
    options?: { cause?: unknown; status?: number; resumeData?: string },
  ) {
    super(`${code}: ${detail}`);
    this.name = "FileSystemError";
    this.code = code;
    this.cause = options?.cause;
    this.status = options?.status;
    this.resumeData = options?.resumeData;
  }
}
