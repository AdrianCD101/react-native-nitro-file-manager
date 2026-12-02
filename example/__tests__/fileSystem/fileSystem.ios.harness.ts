import { describe, it, expect } from "react-native-harness";
import { FileSystem, Paths } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";
import { NAMES, setupUnicodeRoot } from "./unicodeHarnessSupport";

/**
 * iOS-only fileSystem subjects with one test each. They share one app launch (ADR 0019);
 * each keeps its own describe and setup.
 */

describe("FileSystemClient: iOS", () => {
  it("exposes iOS storage locations without Android directories", () => {
    expect(FileSystem.bundleDirectory).toMatch(/^file:\/\/\/.+\/$/);
    expect(FileSystem.libraryDirectory).toMatch(/^file:\/\/\/.+\/$/);
    expect(FileSystem.externalCacheDirectory).toBeUndefined();
    expect(FileSystem.externalFilesDirectory).toBeUndefined();
    expect(FileSystem.externalFilesDirectories).toEqual([]);

    for (const directory of [
      FileSystem.downloadDirectory,
      FileSystem.dcimDirectory,
      FileSystem.picturesDirectory,
      FileSystem.moviesDirectory,
      FileSystem.musicDirectory,
    ]) {
      expect(directory).toBeUndefined();
    }

    for (const directory of Object.values(FileSystem.appleSharedContainers)) {
      expect(directory).toMatch(/^file:\/\/\/.+\/$/);
    }
  });
});

/** iOS only: a file's content URI is its own `file://` URI. */
describe("housekeeping", () => {
  const root = setupCacheRoot("harness-housekeeping-ios");

  describe("contentUri", () => {
    it("returns a URI this library can read back", async () => {
      const file = root.createFile("shared.txt");
      await file.writeText("shared contents");
      const uri = file.contentUri();

      expect(uri).toBe(file.uri);
    });
  });
});

/** iOS: APFS ignores normalization in lookups, so the NFC and NFD spellings name one file. */
describe("Unicode paths", () => {
  const { nextDirectory } = setupUnicodeRoot();

  it("treats NFC and NFD spellings as the platform filesystem does", async () => {
    const directory = nextDirectory();
    const nfc = directory.createFile(NAMES.latinNfc);
    await nfc.writeText("composed");
    const nfd = FileSystem.file(Paths.join(directory, NAMES.latinNfd));
    expect(nfd.exists).toBe(true);
    expect(await nfd.text()).toBe("composed");
    expect(() => nfd.create()).toThrow(/\balreadyExists:/);
    expect(nfd.basename).toBe(NAMES.latinNfd);
  });
});
