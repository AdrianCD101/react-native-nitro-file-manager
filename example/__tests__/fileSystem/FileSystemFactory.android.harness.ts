import { describe, it, expect } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

describe("FileSystemFactory: Android", () => {
  it("exposes Android storage locations without iOS directories", () => {
    expect(FileSystem.bundleDirectory).toBe("asset:///");
    expect(FileSystem.libraryDirectory).toBeUndefined();
    expect(FileSystem.appleSharedContainers).toEqual({});

    for (const directory of [
      FileSystem.externalCacheDirectory,
      FileSystem.externalFilesDirectory,
      FileSystem.downloadDirectory,
      FileSystem.dcimDirectory,
      FileSystem.picturesDirectory,
      FileSystem.moviesDirectory,
      FileSystem.musicDirectory,
    ]) {
      if (directory !== undefined) {
        expect(directory).toMatch(/^file:\/\/\/.+\/$/);
      }
    }
  });

  it("can write and read the app-specific external files directory when available", async () => {
    const uri = FileSystem.externalFilesDirectory;

    if (uri === undefined) {
      return;
    }

    const directory = FileSystem.createDirectory(uri);
    expect(directory.exists).toBe(true);

    const file = directory.createFile(
      `harness-external-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`,
    );

    try {
      await file.writeText("external app files");
      expect(await FileSystem.createFile(file.uri).text()).toBe("external app files");
      expect(file.info().type).toBe("text/plain");
    } finally {
      await file.remove({ idempotent: true });
    }
  });

  it("lists external files volumes primary first and supports IO on each available volume", async () => {
    const uris = FileSystem.externalFilesDirectories;
    expect(new Set(uris).size).toBe(uris.length);
    const primary = FileSystem.externalFilesDirectory;

    if (primary !== undefined) {
      expect(uris[0]).toBe(primary);
    }

    for (const uri of uris) {
      expect(uri).toMatch(/^file:\/\/\/.+\/$/);
      const directory = FileSystem.createDirectory(uri);
      expect(directory.exists).toBe(true);

      const file = directory.createFile(
        `harness-volume-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`,
      );

      try {
        await file.writeText("external volume");
        expect(await FileSystem.createFile(file.uri).text()).toBe("external volume");
      } finally {
        await file.remove({ idempotent: true });
      }
    }
  });
});
