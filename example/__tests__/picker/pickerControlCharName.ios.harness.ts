import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import { names } from "./pickerHarnessSupport";

/**
 * AP-19 (M6) on iOS: a provider-supplied name with a control character.
 * The library refuses to create such a name, so the example app seeds the fixture natively
 * (`HarnessControlNameFixture.swift`, written at launch). The scripted pick must be refused
 * with no import: nothing published, staging empty, the source untouched. Source is ASCII:
 * the control character is an escape, never a raw byte.
 */
const NAME = "bad\u0001name.txt";

const FIXTURE_DIRECTORY = `${FileSystem.cacheDirectory}harness-control-name/`;

// Must match HarnessControlNameFixture.bytes.
const FIXTURE_BYTES = [0x43, 0x54, 0x4c, 0x00, 0x01, 0x7f, 0x80, 0xff, 0x0a];

const SOURCE_URI = `${FIXTURE_DIRECTORY}${encodeURIComponent(NAME)}`;

describe("Picker iOS control-character name (AP-19)", () => {
  const folder = FileSystem.createDirectory(FIXTURE_DIRECTORY);
  const staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);
  const published = FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory);

  // ADR-0007 permits an import to sweep empty private folders. Compare file URIs so that
  // allowed cleanup does not change the baseline, while even a zero-byte copy does.
  async function publishedFiles(directory: Directory = published): Promise<Array<string>> {
    if (!directory.exists) {
      return [];
    }

    const files: Array<string> = [];

    for (const entry of await directory.list()) {
      if (entry.isDirectory) {
        files.push(...(await publishedFiles(entry)));
      } else {
        files.push(entry.uri);
      }
    }

    return files.sort();
  }

  beforeEach(() => {
    PickerTestHooks.reset();
  });

  afterEach(() => {
    PickerTestHooks.reset();
  });

  it("the library cannot create the name, so only the native seed provides it", async () => {
    expect(await names(folder)).toEqual([NAME]);
    expect(() => folder.createFile(NAME)).toThrow();
    expect(await names(folder)).toEqual([NAME]);
  });

  it("refuses a scripted copy pick, imports nothing and leaves the source", async () => {
    const emptyRequest = FileSystem.createDirectory(
      `${published.uri}${PickerTestHooks.nativeProcess.id}/`,
    );

    if (emptyRequest.exists) {
      throw new Error("The owned empty request fixture already exists");
    }

    emptyRequest.create({ intermediates: true });
    const publishedBefore = await publishedFiles();
    const foldersBefore = await names(published);
    const stagingBefore = await names(staging);

    try {
      PickerTestHooks.scriptNextSelection([SOURCE_URI], false);
      const error = await rejection(Picker.pickFile({ mode: "copy" }));

      expect(error.code).toBe("invalidPath");
      expect(await publishedFiles()).toEqual(publishedBefore);

      for (const name of await names(published)) {
        expect(foldersBefore).toContain(name);
      }

      expect(emptyRequest.exists).toBe(false);
      expect(await names(staging)).toEqual(stagingBefore);
      expect(stagingBefore).toEqual([]);

      // The source is intact: same single entry, same size.
      const entries = await folder.list();
      expect(entries.map((entry) => entry.basename)).toEqual([NAME]);
      const source = entries[0];

      if (source === undefined || !("size" in source)) {
        throw new Error("expected a file entry");
      }

      expect(source.size).toBe(FIXTURE_BYTES.length);
    } finally {
      await emptyRequest.remove({ idempotent: true });
    }
  });

  it("refuses a scripted multi-pick containing the name and imports none of it", async () => {
    const publishedBefore = await publishedFiles();
    const foldersBefore = await names(published);

    PickerTestHooks.scriptNextSelection([SOURCE_URI], false);
    const error = await rejection(Picker.pickFiles({ mode: "copy" }));

    expect(error.code).toBe("invalidPath");
    expect(await publishedFiles()).toEqual(publishedBefore);

    for (const name of await names(published)) {
      expect(foldersBefore).toContain(name);
    }

    expect(await names(staging)).toEqual([]);
  });
});
