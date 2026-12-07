import { FileSystemError } from "../errors/FileSystemError";
import type { RequestOperation } from "../specs/RequestOperation.nitro";
import type { ByteProgress } from "../types/ByteProgress";
import { guardAsync } from "./guard";
import { withProgressGate } from "./progressGate";

let factory: (() => RequestOperation) | undefined;

/** Register the native root without importing it into the entry classes. */
export function setRequestOperationFactory(next: () => RequestOperation): void {
  factory = next;
}

export function createRequestOperation(): RequestOperation {
  if (factory === undefined) {
    throw new TypeError("FileSystem was not loaded");
  }

  return factory();
}

/** Delivers the completion count before settling, even if queued updates arrive late. */
export async function withRequestProgress<T>(
  operation: RequestOperation,
  onProgress: ((progress: ByteProgress) => void) | undefined,
  work: (notify: ((progress: ByteProgress) => void) | undefined) => Promise<T>,
): Promise<T> {
  const result = await withProgressGate(onProgress, work);

  if (onProgress !== undefined) {
    const bytesDone = operation.finalBytesDone;

    if (bytesDone !== undefined) {
      try {
        onProgress({ bytesDone, totalBytes: operation.finalTotalBytes });
      } catch (error) {
        // Report a listener exception without changing the outcome of the completed request.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  return result;
}

/** Native decides the result; JS only connects the signal for the lifetime of the request. */
export function withAbortSignal<T, Operation extends { cancel(): void }>(
  signal: AbortSignal | undefined,
  createOperation: () => Operation,
  work: (operation: Operation) => Promise<T>,
  cancelledMessage = "Request was cancelled",
): Promise<T> {
  return guardAsync(async () => {
    requireNotAborted(signal, cancelledMessage);

    return connectAbortSignal(signal, createOperation, work);
  });
}

/**
 * As {@linkcode withAbortSignal}, but an aborted signal still starts the work, with its operation
 * already cancelled. For a request that joins work started earlier, where only native knows
 * whether that work can still be cancelled (ADR-0001).
 */
export function withAbortSignalDecidedNatively<T, Operation extends { cancel(): void }>(
  signal: AbortSignal | undefined,
  createOperation: () => Operation,
  work: (operation: Operation) => Promise<T>,
): Promise<T> {
  return guardAsync(() => connectAbortSignal(signal, createOperation, work));
}

async function connectAbortSignal<T, Operation extends { cancel(): void }>(
  signal: AbortSignal | undefined,
  createOperation: () => Operation,
  work: (operation: Operation) => Promise<T>,
): Promise<T> {
  const operation = createOperation();
  const cancel = () => operation.cancel();
  signal?.addEventListener("abort", cancel);

  try {
    if (signal?.aborted) {
      cancel();
    }

    return await work(operation);
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

/** Also used by the consumer mock before its configured behavior runs. */
export function requireNotAborted(signal?: AbortSignal, message = "Request was cancelled"): void {
  if (signal?.aborted) {
    throw new FileSystemError("cancelled", message);
  }
}
