import { FileSystemError } from "../errors/FileSystemError";
import type { FileSystemEntry } from "../FileSystemEntry";
import type { FileSystemEntry as FileSystemEntrySpec } from "../specs/FileSystemEntry.nitro";
import { readSlot } from "./readSlot";

/**
 * The native object behind each `FileSystemEntry` wrapper, kept under a module-private
 * symbol so the public type carries no private members: the Jest mock can then be a plain
 * object of the same shape, and relocation can read another entry's native object without
 * exposing it.
 *
 * Not a `WeakMap`: Hermes clears WeakMap entries only in full collections, so every entry
 * ever made outlived the young-generation collections that free short-lived objects. Each
 * Android entry holds 3 JNI global references until it is collected, and a loop that made
 * entries filled ART's 51,200-entry table and aborted the app.
 */
const NATIVE_ENTRY = Symbol("nativeEntry");

type Attached = { readonly [NATIVE_ENTRY]?: FileSystemEntrySpec };

export function attachNativeEntry(entry: FileSystemEntry, native: FileSystemEntrySpec): void {
  Object.defineProperty(entry, NATIVE_ENTRY, { value: native });
}

/** The native object of [entry]. Rejects `invalidArgument` for objects this library did not create, such as a Jest mock. */
export function nativeEntryOf(entry: FileSystemEntry): FileSystemEntrySpec {
  // SAFETY: only attachNativeEntry defines the symbol, always with a native entry; any other value reads undefined, and null or undefined is not looked into.
  const native = readSlot(entry as Attached, NATIVE_ENTRY);

  if (native === undefined) {
    throw new FileSystemError(
      "invalidArgument",
      "Expected a File or Directory created by FileSystem",
    );
  }

  return native;
}
