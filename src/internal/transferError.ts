import type { FileSystemError } from "../errors/FileSystemError";
import { toFileSystemError } from "../errors/toFileSystemError";
import type { TransferOperation } from "../specs/TransferOperation.nitro";

/**
 * A rejected transfer reaches JS as a message only, so the HTTP status and resume data that
 * native recorded on the transfer's operation are attached here.
 */
export function transferError(cause: unknown, operation: TransferOperation): FileSystemError {
  return toFileSystemError(cause, {
    status: operation.httpStatus,
    resumeData: operation.resumeData,
  });
}
