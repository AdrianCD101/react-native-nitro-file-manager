import { describe, it, expect } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import {
  BACKING,
  discard,
  names,
  sourceUri,
  setupBacking,
  newlyPublished,
} from "./pickerHarnessSupport";

/**
 * AP-19 (M6) on Android: the example's `HarnessDocumentsProvider` reports hostile
 * `DISPLAY_NAME`s for the `evil-*` fixtures while the backing files keep safe names.
 * The shared Unicode and space names are in pickerNames.harness.ts.
 */
describe("Picker imported filenames (AP-19)", () => {
  const { backing, published } = setupBacking();

  const HOSTILE = ["evil-dotdot.txt", "evil-absolute.txt", "evil-control.txt"];

  for (const name of HOSTILE) {
    it(`${name}: a hostile display name cannot escape the published directory`, async () => {
      await backing.createFile(name).writeText(`hostile ${name}`);
      const before = await names(published);
      const cacheBefore = await names(FileSystem.createDirectory(FileSystem.cacheDirectory));
      PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
      const file = await Picker.pickFile();

      if (file === undefined) {
        throw new Error("expected an imported file");
      }

      try {
        expect(file.uri.startsWith(published.uri)).toBe(true);
        expect(file.basename).toBe("document");
        expect(file.uri).not.toContain("..");
        expect(await file.text()).toBe(`hostile ${name}`);
        // Exactly one new request folder, and nothing new beside the published root.
        expect(await newlyPublished(published, before)).toHaveLength(1);
        expect(await names(FileSystem.createDirectory(FileSystem.cacheDirectory))).toEqual(
          cacheBefore,
        );
        expect(await FileSystem.createFile(`${BACKING}${name}`).text()).toBe(`hostile ${name}`);
      } finally {
        await discard(file);
      }
    });
  }

  it("a multi-pick of every hostile name yields separate owned files and leaves originals", async () => {
    for (const name of HOSTILE) {
      await backing.createFile(name).writeText(`hostile ${name}`);
    }

    PickerTestHooks.scriptNextSelection(HOSTILE.map(sourceUri), false);
    const files = await Picker.pickFiles();

    try {
      expect(files.length).toBe(3);
      expect(new Set(files.map((file) => file.uri)).size).toBe(3);

      for (const file of files) {
        expect(file.uri.startsWith(published.uri)).toBe(true);
        expect(file.basename).toBe("document");
      }

      for (const [index, name] of HOSTILE.entries()) {
        expect(await files[index]?.text()).toBe(`hostile ${name}`);
        expect(await FileSystem.createFile(`${BACKING}${name}`).text()).toBe(`hostile ${name}`);
      }
    } finally {
      for (const file of files) {
        await discard(file);
      }
    }
  });
});
