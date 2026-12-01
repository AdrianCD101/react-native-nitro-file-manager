import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";

describe("Picker initialDirectory: Android", () => {
  // Registered before the folders, so the reset runs before they are removed.
  afterAll(() => {
    PickerTestHooks.reset();
  });

  setupCacheRoot("harness-saf");
  const root = setupCacheRoot("harness-initial-directory");
  let source: File;

  beforeAll(async () => {
    source = root.createFile("export.txt");
    await source.writeText("picker hint fixture");
  });

  beforeEach(() => PickerTestHooks.reset());

  for (const [property, documentId] of [
    ["downloadDirectory", "Download"],
    ["dcimDirectory", "DCIM"],
    ["picturesDirectory", "Pictures"],
    ["moviesDirectory", "Movies"],
    ["musicDirectory", "Music"],
  ] as const) {
    it(`uses ${property} as a SAF hint for every chooser action`, async () => {
      const uri = FileSystem[property];

      if (uri === undefined) {
        return;
      }

      const initialDirectory = FileSystem.createDirectory(uri);
      const expected = `content://com.android.externalstorage.documents/tree/primary%3A${documentId}`;

      PickerTestHooks.scriptNextSelection([], false);
      expect(await Picker.pickFile({ initialDirectory })).toBeUndefined();
      expect(PickerTestHooks.lastInitialDirectoryUri).toBe(expected);
      PickerTestHooks.scriptNextSelection([], false);
      expect(await Picker.pickFiles({ initialDirectory })).toEqual([]);
      expect(PickerTestHooks.lastInitialDirectoryUri).toBe(expected);
      PickerTestHooks.scriptNextSelection([], false);
      expect(await Picker.pickDirectory({ initialDirectory })).toBeUndefined();
      expect(PickerTestHooks.lastInitialDirectoryUri).toBe(expected);
      PickerTestHooks.scriptNextSelection([], false);
      expect(await Picker.exportFile(source, { initialDirectory })).toBeUndefined();
      expect(PickerTestHooks.lastInitialDirectoryUri).toBe(expected);
      expect(PickerTestHooks.nativeRequestsStarted).toBe(4);
      expect(PickerTestHooks.presentationsStarted).toBe(4);
      expect(PickerTestHooks.grantsAcquired).toBe(0);
    });
  }

  it("preserves an existing SAF tree hint", async () => {
    const uri = "content://com.nitrofilemanagerexample.documents/tree/root";
    const initialDirectory = FileSystem.createDirectory(uri);
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.pickDirectory({ initialDirectory })).toBeUndefined();
    expect(PickerTestHooks.lastInitialDirectoryUri).toBe(initialDirectory.uri);
  });

  it("omits unrelated local folders and clears the recorded hint when absent or reset", async () => {
    const uri = FileSystem.picturesDirectory;

    if (uri === undefined) {
      return;
    }

    PickerTestHooks.scriptNextSelection([], false);
    await Picker.pickFile({ initialDirectory: FileSystem.createDirectory(uri) });
    expect(PickerTestHooks.lastInitialDirectoryUri).toBeDefined();

    PickerTestHooks.scriptNextSelection([], false);
    await Picker.pickFile();
    expect(PickerTestHooks.lastInitialDirectoryUri).toBeUndefined();

    for (const initialDirectory of [root, FileSystem.createDirectory(`${uri}child/`)]) {
      PickerTestHooks.scriptNextSelection([], false);
      expect(await Picker.pickDirectory({ initialDirectory })).toBeUndefined();
      expect(PickerTestHooks.lastInitialDirectoryUri).toBeUndefined();
    }

    PickerTestHooks.scriptNextSelection([], false);
    await Picker.pickFile({ initialDirectory: FileSystem.createDirectory(uri) });
    PickerTestHooks.reset();
    expect(PickerTestHooks.lastInitialDirectoryUri).toBeUndefined();
  });
});
