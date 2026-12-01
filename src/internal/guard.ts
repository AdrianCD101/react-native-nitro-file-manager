import { toFileSystemError } from "../errors/toFileSystemError";

/** Run a synchronous native call, rethrowing any failure as a `FileSystemError`. */
export function guard<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    throw toFileSystemError(error);
  }
}

/**
 * Run a native call that returns a promise, rejecting any failure as a
 * `FileSystemError`. A synchronous throw inside [call] becomes a rejection too,
 * so promise-returning methods never throw.
 */
export async function guardAsync<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw toFileSystemError(error);
  }
}
