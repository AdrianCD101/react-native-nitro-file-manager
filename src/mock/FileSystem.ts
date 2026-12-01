import type { FileSystemClient } from "../FileSystemClient";
import { requireNotAborted } from "../internal/requestOperation";
import { createMockDirectory } from "./createMockDirectory";
import { createMockFile } from "./createMockFile";
import { mockSync } from "./mockMethod";

/**
 * The {@linkcode FileSystemClient} mock. `supportsPublish` is writable here, so a test can play
 * a device that cannot publish.
 */
export type MockFileSystem = Omit<jest.Mocked<FileSystemClient>, "supportsPublish"> & {
  supportsPublish: boolean;
};

/**
 * Create a fresh {@linkcode FileSystemClient} mock with deterministic storage locations.
 * `supportsPublish` is `true`.
 */
export function createMockFileSystem(): MockFileSystem {
  return {
    supportsPublish: true,
    cacheDirectory: "file:///mock/cache/",
    noBackupDirectory: "file:///mock/no-backup/",
    documentDirectory: "file:///mock/documents/",
    bundleDirectory: "file:///mock/bundle/",
    libraryDirectory: undefined,
    externalCacheDirectory: undefined,
    externalFilesDirectory: undefined,
    externalFilesDirectories: [],
    appleSharedContainers: {},
    downloadDirectory: undefined,
    dcimDirectory: undefined,
    picturesDirectory: undefined,
    moviesDirectory: undefined,
    musicDirectory: undefined,
    getTotalDiskSpace: jest.fn<number, []>(() => 1024 * 1024 * 1024),
    getAvailableDiskSpace: jest.fn<number, []>(() => 512 * 1024 * 1024),
    file: jest.fn<ReturnType<FileSystemClient["file"]>, Parameters<FileSystemClient["file"]>>(
      (uri) => createMockFile(uri),
    ),
    directory: jest.fn<
      ReturnType<FileSystemClient["directory"]>,
      Parameters<FileSystemClient["directory"]>
    >((uri) => createMockDirectory(uri)),
    publish: jest.fn<
      ReturnType<FileSystemClient["publish"]>,
      Parameters<FileSystemClient["publish"]>
    >(async (file, options) => {
      requireNotAborted(options?.signal, "Publish was cancelled");

      return createMockFile(
        `file:///mock/documents/${options?.folder === undefined ? "" : `${options.folder}/`}${options?.name ?? file.basename}`,
      );
    }),
    entry: mockSync<FileSystemClient["entry"]>("FileSystem.entry"),
    findEntry: mockSync<FileSystemClient["findEntry"]>("FileSystem.findEntry"),
  };
}

/** Jest replacement for the native root; use {@linkcode createMockFileSystem} to restore defaults. */
export const FileSystem = createMockFileSystem();
