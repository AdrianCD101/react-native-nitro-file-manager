import type { FileSystemEntry } from "../FileSystemEntry";
import type { EntryInfo } from "../types/EntryInfo";
import { mockAsync, mockCancellableAsync, mockSync } from "./mockMethod";

export type EntryMetadata = Pick<
  FileSystemEntry,
  "basename" | "exists" | "modificationTime" | "creationTime" | "parentUri"
>;

export function createMockEntry(
  uri: string,
  isDirectory: boolean,
  overrides: Partial<EntryMetadata>,
): jest.Mocked<FileSystemEntry> & { size?: number; type?: string } {
  const entry: jest.Mocked<FileSystemEntry> & { size?: number; type?: string } = {
    uri,
    isDirectory,
    basename: overrides.basename ?? uri.replace(/\/+$/, "").split("/").pop() ?? "",
    exists: overrides.exists ?? false,
    modificationTime: overrides.modificationTime,
    creationTime: overrides.creationTime,
    parentUri: overrides.parentUri,
    create: mockSync<FileSystemEntry["create"]>("FileSystemEntry.create"),
    info: jest.fn<EntryInfo, []>(() => ({
      uri: entry.uri,
      exists: entry.exists,
      isDirectory: entry.isDirectory,
      size: !entry.isDirectory && entry.exists ? entry.size : undefined,
      type: !entry.isDirectory ? entry.type : undefined,
      modificationTime: entry.modificationTime,
      creationTime: entry.creationTime,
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
