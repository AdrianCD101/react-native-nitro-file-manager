import { toFileSystemError } from "../errors/toFileSystemError";

export function guard<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    throw toFileSystemError(error);
  }
}

/** A synchronous throw in `call` rejects too, so promise-returning methods never throw. */
export async function guardAsync<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw toFileSystemError(error);
  }
}
