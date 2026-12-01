import type { Directory } from "../Directory";
import type { File } from "../File";

/** Builds a `File` or `Directory` for a URI reported by a native watcher. */
export type EntryResolver = (uri: string, isDirectory: boolean) => File | Directory;

let resolver: EntryResolver | undefined;

/**
 * Register the resolver backed by the native root. `FileSystem.ts` does this at
 * load, so the entry classes can build watch targets without importing the root
 * themselves; importing it would construct a native object at module load and
 * break the Jest suites that exercise the wrappers over fake natives.
 */
export function setEntryResolver(next: EntryResolver): void {
  resolver = next;
}

/** Build the entry object for a watched URI. Throws when no resolver was registered. */
export function resolveEntry(uri: string, isDirectory: boolean): File | Directory {
  if (resolver === undefined) {
    throw new TypeError(
      "react-native-nitro-file-manager: FileSystem was not loaded, so watch events cannot be resolved",
    );
  }

  return resolver(uri, isDirectory);
}
