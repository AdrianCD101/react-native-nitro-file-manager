import type { FileSystemError } from "../errors/FileSystemError";
import { toFileSystemError } from "../errors/toFileSystemError";
import type { TransferOperation } from "../specs/TransferOperation.nitro";

/** A rejection reaches JS as a message only, so status and resume data come from the operation. */
export function transferError(cause: unknown, operation: TransferOperation): FileSystemError {
  return toFileSystemError(cause, {
    status: operation.httpStatus,
    resumeData: operation.resumeData,
  });
}
