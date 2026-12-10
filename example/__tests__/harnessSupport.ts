import { afterAll, beforeAll, expect } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { toFileSystemError } from "../../src/errors/toFileSystemError";

// Shared by every module's suites; one module's helpers stay in its own support file.

/** The error a synchronous call throws; any other throw, or none, fails the test. */
export function thrown(call: () => void): FileSystemError {
  try {
    call();
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("expected a throw");
}

/** The FileSystemError a promise rejects with; a non-Promise, fulfilment or other error fails. */
export async function rejection(promise: Promise<unknown>): Promise<FileSystemError> {
  expect(promise).toBeInstanceOf(Promise);

  try {
    await promise;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("expected a rejection");
}

// Converts native test-hook errors as the public layer does; an unknown code is thrown again.
export async function code(result: Promise<unknown>): Promise<string> {
  try {
    await result;
  } catch (error) {
    const converted = toFileSystemError(error);

    if (converted.code !== "unknown") {
      return converted.code;
    }

    throw error;
  }

  return "fulfilled";
}

export function codeOfSync(work: () => void): string {
  try {
    work();
  } catch (error) {
    const converted = toFileSystemError(error);

    if (converted.code !== "unknown") {
      return converted.code;
    }

    throw error;
  }

  return "returned";
}

// Call once inside a describe; the hooks rerun per nested describe, so both are idempotent.
export function setupCacheRoot(name: string): Directory {
  const root = FileSystem.directory(`${FileSystem.cacheDirectory}${name}/`);

  beforeAll(async () => {
    await root.remove({ idempotent: true });
    root.create();
  });

  afterAll(async () => {
    await root.remove({ idempotent: true });
  });

  return root;
}

// Listings come back in no defined order.
export function byUri(left: { uri: string }, right: { uri: string }): number {
  return left.uri.localeCompare(right.uri);
}
