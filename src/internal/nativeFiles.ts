import { FileSystemError } from "../errors/FileSystemError";
import type { File } from "../File";
import type { File as FileSpec } from "../specs/File.nitro";
import { readSlot } from "./readSlot";

// Preserve the constructor's concrete type instead of downcasting the base-entry slot.
// A symbol rather than a WeakMap for the reason given in nativeEntries.ts.
const NATIVE_FILE = Symbol("nativeFile");

type Attached = { readonly [NATIVE_FILE]?: FileSpec };

export function attachNativeFile(file: File, native: FileSpec): void {
  Object.defineProperty(file, NATIVE_FILE, { value: native });
}

export function nativeFileOf(file: File): FileSpec {
  // Only attachNativeFile defines the symbol, always with a native file; any other value reads
  // undefined, and null or undefined is not looked into.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only attachNativeFile defines the symbol
  const native = readSlot(file as Attached, NATIVE_FILE);

  if (native === undefined) {
    throw new FileSystemError("invalidArgument", "Expected a File created by FileSystem");
  }

  return native;
}
