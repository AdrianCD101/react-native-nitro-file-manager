import type { Directory } from "../Directory";
import type { File } from "../File";

export type EntryResolver = (uri: string, isDirectory: boolean) => File | Directory;

let resolver: EntryResolver | undefined;

// Set by FileSystem.ts: importing the root here breaks the Jest suites over fake natives.
export function setEntryResolver(next: EntryResolver): void {
  resolver = next;
}

export function resolveEntry(uri: string, isDirectory: boolean): File | Directory {
  if (resolver === undefined) {
    throw new TypeError(
      "react-native-nitro-file-manager: FileSystem was not loaded, so watch events cannot be resolved",
    );
  }

  return resolver(uri, isDirectory);
}
