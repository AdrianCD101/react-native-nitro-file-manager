import type { EntryInfo } from "../types/EntryInfo";
import type { DirectoryListing } from "./DirectoryListing.nitro";
import type { File } from "./File.nitro";
import type { FileSystemEntry } from "./FileSystemEntry.nitro";
import type { RequestOperation } from "./RequestOperation.nitro";

/** A directory extending {@linkcode FileSystemEntry} with child creation and enumeration. */
export interface Directory extends FileSystemEntry {
  /**
   * Sum file-content bytes recursively, excluding directory metadata and entries
   * skipped by list(). Empty trees return zero. Counts each file entry separately;
   * this is not allocated disk space or an atomic snapshot. Missing entries and
   * access failures reject; totals beyond Number.MAX_SAFE_INTEGER reject with ioError.
   * The operation can stop the walk at its next entry, or next chunk of a file of unknown size.
   */
  getSize(operation: RequestOperation): Promise<number>;

  /** List immediate children as file or directory objects, without recursive traversal or guaranteed ordering. The operation can stop it at its next entry. */
  list(operation: RequestOperation): Promise<DirectoryListing>;

  /**
   * Snapshot the immediate children's metadata in one native call. Same entry
   * selection and unspecified order as list(); each row has exists: true.
   * Not recursive or atomic against concurrent changes. Missing directories and
   * access failures reject; unavailable metadata remains undefined.
   * The operation can stop it at its next entry.
   */
  listInfo(operation: RequestOperation): Promise<Array<EntryInfo>>;

  /**
   * Create an empty child file synchronously and return it. The name must be a
   * single path component; an existing child causes an error. The optional MIME
   * type is a hint for URI backends that support it.
   */
  createFile(name: string, mimeType?: string): File;

  /** Create a child directory synchronously and return it. Accepts one path component; an existing child causes an error. */
  createDirectory(name: string): Directory;
}
