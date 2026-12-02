import type { FileSystemEntry } from "../FileSystemEntry";
import type { EntryInfo } from "../types/EntryInfo";
import { mockAsync, mockCancellableAsync, mockSync } from "./mockMethod";

export type EntryMetadata = Pick<
  FileSystemEntry,
  "basename" | "exists" | "modificationTime" | "parentUri"
>;

/** The members both kinds share. `create` is each kind's own, as its options differ. */
type MockEntry = Omit<jest.Mocked<FileSystemEntry>, "create"> & { size?: number; type?: string };

export function createMockEntry(
  uri: string,
  isDirectory: boolean,
  overrides: Partial<EntryMetadata>,
): MockEntry {
  const entry: MockEntry = {
    uri,
    isDirectory,
    basename: overrides.basename ?? uri.replace(/\/+$/, "").split("/").pop() ?? "",
    exists: overrides.exists ?? false,
    modificationTime: overrides.modificationTime,
    parentUri: overrides.parentUri,
    info: jest.fn<EntryInfo, []>(() => ({
      uri: entry.uri,
      basename: entry.basename,
      exists: entry.exists,
      isDirectory: entry.isDirectory,
      size: !entry.isDirectory && entry.exists ? entry.size : undefined,
      type: !entry.isDirectory ? entry.type : undefined,
      modificationTime: entry.modificationTime,
    })),
    remove: mockAsync<FileSystemEntry["remove"]>("FileSystemEntry.remove"),
    copy: mockCancellableAsync<FileSystemEntry["copy"]>(
      "FileSystemEntry.copy",
      (_to, options) => options?.signal,
    ),
    move: mockCancellableAsync<FileSystemEntry["move"]>(
      "FileSystemEntry.move",
      (_to, options) => options?.signal,
    ),
    rename: mockAsync<FileSystemEntry["rename"]>("FileSystemEntry.rename"),
    watch: mockSync<FileSystemEntry["watch"]>("FileSystemEntry.watch"),
    touch: mockSync<FileSystemEntry["touch"]>("FileSystemEntry.touch"),
  };

  return entry;
}
