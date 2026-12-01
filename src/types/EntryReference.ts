import type { DirectoryListing } from "../specs/DirectoryListing.nitro";
import type { FileSystemEntry } from "../specs/FileSystemEntry.nitro";

/** Internal bridge input: either a standalone entry or an indexed listing child. */
export interface EntryReference {
  entry?: FileSystemEntry;
  listing?: DirectoryListing;
  index?: number;
}
