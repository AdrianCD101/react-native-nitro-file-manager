import { describe, it, expect } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { BACKING, discard, sourceUri, setupBacking } from "./pickerHarnessSupport";

/**
 * AP-19 (M6): unsafe and unusual provider names stay inside owned imports.
 * Both platforms keep Unicode and space names. Hostile names are Android only and
 * live in pickerNames.android.harness.ts: iOS delivers URLs, so `../` and absolute
 * names cannot occur, and the library refuses to seed control-character names.
 * Source is ASCII: non-ASCII characters are written as escapes.
 */
const UNICODE = "naive-r\u00e9sum\u00e9-\u65e5\u672c.txt";

const SPACES = "with  several   spaces.txt";

const MIXED = "caf\u00e9 \u65e5\u672c \ud83d\udcc4 report.txt";

describe("Picker imported filenames (AP-19)", () => {
  const { backing, published } = setupBacking();

  for (const name of [UNICODE, SPACES, MIXED]) {
    it(`preserves the name ${JSON.stringify(name)}`, async () => {
      await backing.createFile(name).writeText(`bytes of ${name}`);
      PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
      const file = await Picker.pickFile();

      if (file === undefined) {
        throw new Error("expected an imported file");
      }

      try {
        expect(file.basename.normalize("NFC")).toBe(name.normalize("NFC"));
        expect(file.uri.startsWith(published.uri)).toBe(true);
        expect(await file.text()).toBe(`bytes of ${name}`);
        expect(await FileSystem.createFile(`${BACKING}${encodeURI(name)}`).text()).toBe(
          `bytes of ${name}`,
        );
      } finally {
        await discard(file);
      }
    });
  }

  // iOS control-character names: the library refuses to create such an entry, so the example
  // app seeds one natively. pickerControlCharName.ios.harness.ts proves iOS refuses the import
  // with invalidPath.
});
