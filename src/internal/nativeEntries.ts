import { FileSystemError } from "../errors/FileSystemError";
import type { FileSystemEntry } from "../FileSystemEntry";
import type { FileSystemEntry as FileSystemEntrySpec } from "../specs/FileSystemEntry.nitro";
import { readSlot } from "./readSlot";

// Not a private field, so a plain-object Jest mock still matches the public type.
// Not a WeakMap: Hermes clears those only in full GCs, so each Android entry's 3 JNI global refs
// outlived young-generation GCs until ART's 51,200-entry table filled and aborted the app.
const NATIVE_ENTRY = Symbol("nativeEntry");

type Attached = { readonly [NATIVE_ENTRY]?: FileSystemEntrySpec };

export function attachNativeEntry(entry: FileSystemEntry, native: FileSystemEntrySpec): void {
  Object.defineProperty(entry, NATIVE_ENTRY, { value: native });
}

export function nativeEntryOf(entry: FileSystemEntry): FileSystemEntrySpec {
  // Only attachNativeEntry defines the symbol, always with a native entry; any other value reads
  // undefined, and null or undefined is not looked into.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only attachNativeEntry defines the symbol
  const native = readSlot(entry as Attached, NATIVE_ENTRY);

  if (native === undefined) {
    throw new FileSystemError(
      "invalidArgument",
      "Expected a File or Directory created by FileSystem",
    );
  }

  return native;
}
