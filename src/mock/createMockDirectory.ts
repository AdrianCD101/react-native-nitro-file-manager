import { Directory } from "../Directory";
import { requireNotAborted } from "../internal/requestOperation";
import type { EntryInfo } from "../types/EntryInfo";
import type { EntryMetadata } from "./createMockEntry";
import { createMockEntry } from "./createMockEntry";
import { mockCancellableAsync, mockSync } from "./mockMethod";

/** Create an independent Jest mock of {@linkcode Directory}; listInfo derives from configured list results unless overridden. */
export function createMockDirectory(
  uri: string,
  overrides: Partial<EntryMetadata> = {},
): jest.Mocked<Directory> {
  const directory: jest.Mocked<Directory> = Object.assign(createMockEntry(uri, true, overrides), {
    isDirectory: true as const,
    create: mockSync<Directory["create"]>("Directory.create"),
    getSize: mockCancellableAsync<Directory["getSize"]>(
      "Directory.getSize",
      (options) => options?.signal,
    ),
    list: mockCancellableAsync<Directory["list"]>("Directory.list", (options) => options?.signal),
    listInfo: jest.fn<Promise<Array<EntryInfo>>, Parameters<Directory["listInfo"]>>(
      async (options) => {
        requireNotAborted(options?.signal);
        const entries = await directory.list();

        return entries.map((entry) => ({
          ...entry.info(),
          exists: true,
        }));
      },
    ),
    createFile: mockSync<Directory["createFile"]>("Directory.createFile"),
    createDirectory: mockSync<Directory["createDirectory"]>("Directory.createDirectory"),
  });

  // Last, once every member is an own mock: assigning through the class's getters would throw.
  Object.setPrototypeOf(directory, Directory.prototype);

  return directory;
}
