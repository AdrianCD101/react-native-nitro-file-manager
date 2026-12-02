// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { FileSystemEntry } from "../FileSystemEntry";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { DirectoryCreateOptions } from "./DirectoryCreateOptions";
// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc links.
import type { FileCreateOptions } from "./FileCreateOptions";

/**
 * Controls creation by {@linkcode FileSystemEntry.create}, for either kind of entry.
 * {@linkcode FileCreateOptions} and {@linkcode DirectoryCreateOptions} add the option that
 * decides an existing entry of their kind.
 */
export interface EntryCreateOptions {
  /**
   * Create missing parent directories rather than failing when a parent is absent.
   * @default false
   */
  intermediates?: boolean;
}
