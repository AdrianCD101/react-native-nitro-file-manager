import { afterAll, beforeAll, expect } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { toFileSystemError } from "../../src/errors/toFileSystemError";

/** Helpers for every module's Harness suites. One module's helpers stay in its support file. */

/** The error a synchronous call throws. Anything else thrown, or no throw, fails the test. */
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

/**
 * The FileSystemError a promise rejects with. A non-Promise argument, a fulfilment or any other
 * error fails the test.
 */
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

/**
 * The error code a promise rejects with, or `fulfilled`. Native test-hook errors are converted as
 * the public layer does; an error with no known code is thrown again.
 */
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

/** The error code a synchronous call throws, or `returned`. Errors are handled as in `code`. */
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

/**
 * An empty cache directory for the calling suite, cleared first and removed after. Call it once
 * inside a `describe`. Its hooks rerun for each nested `describe`, so both are idempotent.
 */
export function setupCacheRoot(name: string): Directory {
  const root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}${name}/`);

  beforeAll(async () => {
    await root.remove({ idempotent: true });
    root.create();
  });

  afterAll(async () => {
    await root.remove({ idempotent: true });
  });

  return root;
}

/** Orders entries by URI, for comparing listings that come back in no defined order. */
export function byUri(left: { uri: string }, right: { uri: string }): number {
  return left.uri.localeCompare(right.uri);
}
