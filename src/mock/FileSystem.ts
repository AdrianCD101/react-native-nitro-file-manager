import type { FileSystemFactory } from "../FileSystemFactory";
import { requireNotAborted } from "../internal/requestOperation";
import { createMockDirectory } from "./createMockDirectory";
import { createMockFile } from "./createMockFile";
import { mockSync } from "./mockMethod";

/**
 * The {@linkcode FileSystemFactory} mock. `supportsPublish` is writable here, so a test can play
 * a device that cannot publish.
 */
export type MockFileSystem = Omit<jest.Mocked<FileSystemFactory>, "supportsPublish"> & {
  supportsPublish: boolean;
};

/**
 * Create a fresh {@linkcode FileSystemFactory} mock with deterministic storage locations.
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
    createFile: jest.fn<
      ReturnType<FileSystemFactory["createFile"]>,
      Parameters<FileSystemFactory["createFile"]>
    >((uri) => createMockFile(uri)),
    createDirectory: jest.fn<
      ReturnType<FileSystemFactory["createDirectory"]>,
      Parameters<FileSystemFactory["createDirectory"]>
    >((uri) => createMockDirectory(uri)),
    publish: jest.fn<
      ReturnType<FileSystemFactory["publish"]>,
      Parameters<FileSystemFactory["publish"]>
    >(async (file, options) => {
      requireNotAborted(options?.signal, "Publish was cancelled");

      return createMockFile(
        `file:///mock/documents/${options?.folder === undefined ? "" : `${options.folder}/`}${options?.name ?? file.basename}`,
      );
    }),
    entry: mockSync<FileSystemFactory["entry"]>("FileSystem.entry"),
    findEntry: mockSync<FileSystemFactory["findEntry"]>("FileSystem.findEntry"),
  };
}

/** Jest replacement for the native root; use {@linkcode createMockFileSystem} to restore defaults. */
export const FileSystem = createMockFileSystem();
