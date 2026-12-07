import { describe, it, expect, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { discard, pngBytes } from "./pickerHarnessSupport";

/**
 * The system photo picker hands over plain `content://` URIs, not Storage Access Framework
 * documents, so a media pick reads them through the non-document branch of the picker's source
 * metadata and open. The example's `HarnessContentProvider` serves such URIs from
 * `cacheDir/harness-content/` (ADR-0043).
 */
const CONTENT_ROOT = `${FileSystem.cacheDirectory}harness-content/`;

const CONTENT_AUTHORITY = "content://com.nitrofilemanagerexample.harness/";

describe("Picker media picks of plain content URIs", () => {
  const backing = FileSystem.directory(CONTENT_ROOT);

  beforeEach(async () => {
    PickerTestHooks.reset();
    backing.create({ idempotent: true });
    await backing.createFile("media-photo.png").writeBytes(pngBytes());
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await FileSystem.file(`${CONTENT_ROOT}media-photo.png`).remove({ idempotent: true });
  });

  it("imports a photo from a plain content URI with its provider name and type", async () => {
    const starts: Array<number> = [];
    PickerTestHooks.scriptNextMediaSelection([`${CONTENT_AUTHORITY}media-photo.png`]);
    const photo = await Picker.pickMediaFile({ onImportStart: (count) => starts.push(count) });

    if (photo === undefined) {
      throw new Error("expected an imported photo");
    }

    try {
      expect(photo.basename).toBe("media-photo.png");
      expect(photo.type).toBe("image/png");
      expect(photo.size).toBe(pngBytes().byteLength);
      expect(photo.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
      expect(starts).toEqual([1]);
    } finally {
      await discard(photo);
    }
  });
});
