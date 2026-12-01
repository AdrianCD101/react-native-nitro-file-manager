import { describe, it, expect, waitFor } from "react-native-harness";
import { FileSystem, Paths } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";
import { NAMES, setupUnicodeRoot } from "./unicodeHarnessSupport";
import { EVENT_WAIT, has, setupWatchRoot } from "./watcherHarnessSupport";

/**
 * iOS-only fileSystem subjects with one test each. They share one app launch (ADR 0019);
 * each keeps its own describe and setup.
 */

describe("FileSystemFactory: iOS", () => {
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
    const nfd = FileSystem.createFile(Paths.join(directory, NAMES.latinNfd));
    expect(nfd.exists).toBe(true);
    expect(await nfd.text()).toBe("composed");
    expect(() => nfd.create()).toThrow(/\balreadyExists:/);
    expect(nfd.basename).toBe(NAMES.latinNfd);
  });
});

/** iOS does not pair renames: a move inside a watched directory reports a delete and a create. */
describe("FileSystemEntry.watch", () => {
  const { nextDirectory, watch } = setupWatchRoot();

  describe("directories", () => {
    it("reports a move inside the directory as deleted then created", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const from = child.uri;
      const { events } = watch(directory);
      await child.rename("b.txt");
      await waitFor(() => expect(has(events, "deleted", from)).toBe(true), EVENT_WAIT);
      await waitFor(
        () => expect(has(events, "created", `${directory.uri}b.txt`)).toBe(true),
        EVENT_WAIT,
      );
      expect(events.some((event) => event.newTarget !== undefined)).toBe(false);
    });
  });
});
