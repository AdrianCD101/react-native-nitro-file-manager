import { Platform } from "react-native";
import { describe, it, expect, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { discard, pngBytes } from "./pickerHarnessSupport";

// The photo picker hands over plain `content://` URIs, not SAF documents (ADR-0043).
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

describe("Picker media picks that request the location", () => {
  beforeEach(() => {
    PickerTestHooks.reset();
  });

  afterAll(() => {
    PickerTestHooks.reset();
  });

  it("asks the system photo picker to keep the location, for one item and for several", async () => {
    // Below API 33 the pick may fall back to a picker that takes no such request (ADR-0043).
    if (Number(Platform.Version) < 33) {
      return;
    }

    PickerTestHooks.scriptNextMediaSelection([]);
    await Picker.pickMediaFile({ android: { requestLocation: true } });
    expect(PickerTestHooks.lastPickRequestedLocation).toBe(true);

    for (const limit of [undefined, 1, 5]) {
      PickerTestHooks.reset();
      PickerTestHooks.scriptNextMediaSelection([]);
      await Picker.pickMediaFiles({ limit, android: { requestLocation: true } });
      expect(PickerTestHooks.lastPickRequestedLocation).toBe(true);
    }
  });

  it("does not ask for the location by default or when it is off", async () => {
    PickerTestHooks.scriptNextMediaSelection([]);
    await Picker.pickMediaFile();
    expect(PickerTestHooks.lastPickRequestedLocation).toBe(false);

    PickerTestHooks.scriptNextMediaSelection([]);
    await Picker.pickMediaFiles({ android: { requestLocation: false } });
    expect(PickerTestHooks.lastPickRequestedLocation).toBe(false);
  });
});
