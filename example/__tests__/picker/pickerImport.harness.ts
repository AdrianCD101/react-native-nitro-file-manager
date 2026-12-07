import { Platform } from "react-native";
import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  waitUntil,
} from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import { expectNothingPublished } from "./pickerHarnessSupport";
import { awaitHeldAt, HOLD_TIMEOUT } from "./pickerHoldSupport";

/**
 * Import copy failure and cleanup (manual case C5, and the recoverable half of
 * C6) through the picker test hooks. The chooser is bypassed with a scripted
 * selection of sandbox sources: `file://` on iOS, documents of the example's own
 * `HarnessDocumentsProvider` on Android. Disk-full is injected at the second
 * destination write, so one item has already finished staging when the batch fails.
 */
const AUTHORITY = "com.nitrofilemanagerexample.documents";

const BACKING = `${FileSystem.cacheDirectory}harness-saf/`;

/** How the scripted selection spells a seeded file, per platform. */
function sourceUri(name: string): string {
  if (Platform.OS === "android") {
    return `content://${AUTHORITY}/tree/root/document/${encodeURIComponent(`root/${name}`)}`;
  }

  return `${BACKING}${name}`;
}

async function names(directory: Directory): Promise<Array<string>> {
  if (!directory.exists) {
    return [];
  }

  return (await directory.list()).map((entry) => entry.basename).sort();
}

async function removePublishedBatch(
  published: Directory,
  files: ReadonlyArray<{ uri: string }>,
): Promise<void> {
  // Remove the whole request folder, not only the copies: an empty folder left here
  // would be swept by C5's failed import (ADR-0007) and change its published baseline.
  const request = files[0]?.uri.slice(published.uri.length).split("/")[0];

  if (request) {
    await FileSystem.directory(`${published.uri}${request}/`).remove();
  }
}

describe("Picker import failure", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;

  beforeAll(() => {
    backing = FileSystem.directory(BACKING);
    staging = FileSystem.directory(PickerTestHooks.importStagingDirectory);
    published = FileSystem.directory(PickerTestHooks.importPublishedDirectory);
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("first.txt").writeText("first source\n");
    await backing.createFile("second.txt").writeText("second source, longer bytes\n");
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("imports a scripted selection without presenting the chooser", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    const files = await Picker.pickFiles();
    expect(files.map((file) => file.basename)).toEqual(["first.txt", "second.txt"]);
    expect(await files[0]?.text()).toBe("first source\n");
    expect(await files[1]?.text()).toBe("second source, longer bytes\n");
    expect(PickerTestHooks.importSinksOpened).toBe(2);

    for (const file of files) {
      expect(file.uri.startsWith(published.uri)).toBe(true);
    }

    expect(await names(staging)).toEqual([]);
    await removePublishedBatch(published, files);
  });

  it("C5: a later destination write failure rejects, publishes nothing, and cleans every output", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.failImportWrite(2);

    const error = await rejection(Picker.pickFiles());
    expect(error.code).toBe("ioError");
    expect(error.message.toLowerCase()).toContain("space");

    // Both sinks opened: the first item finished staging before the second failed.
    expect(PickerTestHooks.importSinksOpened).toBe(2);
    // Cleanup finished before the error was reported (ADR 0021).
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, publishedBefore);
    expect(await FileSystem.file(`${BACKING}first.txt`).text()).toBe("first source\n");
    expect(await FileSystem.file(`${BACKING}second.txt`).text()).toBe(
      "second source, longer bytes\n",
    );
  });

  it("C6 (recoverable half): the next import succeeds once the fault is gone", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.failImportWrite(1);
    expect((await rejection(Picker.pickFiles())).code).toBe("ioError");
    expect(await names(staging)).toEqual([]);

    PickerTestHooks.scriptNextSelection([sourceUri("second.txt")], false);
    const file = await Picker.pickFile();

    if (file === undefined) {
      throw new Error("expected an imported file");
    }

    expect(await file.text()).toBe("second source, longer bytes\n");
    expect(await names(staging)).toEqual([]);
    await file.remove();
  });

  it("a dismissed scripted selection resolves empty and opens no sink", async () => {
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.pickFiles()).toEqual([]);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
  });

  it("includes the imported MIME provenance in info snapshots", async () => {
    const name = Platform.OS === "android" ? "mime-png-report.txt" : "report.txt";
    await backing.createFile(name).writeText("fixture");
    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    const imported = await Picker.pickFile();

    if (imported === undefined) {
      throw new Error("Expected an imported file");
    }

    try {
      const expected = Platform.OS === "android" ? "image/png" : "text/plain";
      expect(imported.type).toBe(expected);
      expect(imported.info().type).toBe(expected);
      expect(imported.exists).toBe(true);
      expect(imported.size).toBe(7);
    } finally {
      await imported.remove();
    }
  });

  it("calls onImportStart once with the selection count before any copy", async () => {
    await backing.createFile("third.txt").writeText("third source\n");
    PickerTestHooks.scriptNextSelection(
      [sourceUri("first.txt"), sourceUri("second.txt"), sourceUri("third.txt")],
      false,
    );
    PickerTestHooks.holdNextPick("beforeCopy", HOLD_TIMEOUT);

    const counts: Array<number> = [];

    const pending = Picker.pickFiles({
      onImportStart: (count) => {
        counts.push(count);
      },
    });

    try {
      await awaitHeldAt("beforeCopy");
      await waitUntil(() => counts.length === 1);
      expect(counts).toEqual([3]);
      expect(PickerTestHooks.importSinksOpened).toBe(0);
    } finally {
      PickerTestHooks.releasePickHold();
    }

    const files = await pending;
    expect(files).toHaveLength(3);
    expect(counts).toEqual([3]);
    expect(PickerTestHooks.importSinksOpened).toBe(3);
    await removePublishedBatch(published, files);
  });

  it("does not call onImportStart when pickFile is dismissed or pickFiles uses open mode", async () => {
    const dismissedCounts: Array<number> = [];
    PickerTestHooks.scriptNextSelection([], false);

    const dismissed = await Picker.pickFile({
      onImportStart: (count) => {
        dismissedCounts.push(count);
      },
    });

    expect(dismissed).toBeUndefined();
    expect(dismissedCounts).toEqual([]);

    const openCounts: Array<number> = [];
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);

    const opened = await Picker.pickFiles({
      mode: "open",
      onImportStart: (count) => {
        openCounts.push(count);
      },
    });

    expect(opened).toHaveLength(2);
    expect(openCounts).toEqual([]);
  });

  it("rejects cancelled after cleanup when aborted after onImportStart", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.holdNextPick("beforeCopy", HOLD_TIMEOUT);

    const controller = new AbortController();
    const counts: Array<number> = [];

    const pending = Picker.pickFiles({
      signal: controller.signal,
      onImportStart: (count) => {
        counts.push(count);
      },
    });

    try {
      await awaitHeldAt("beforeCopy");
      await waitUntil(() => counts.length === 1);
      expect(counts).toEqual([2]);
      controller.abort();
    } finally {
      PickerTestHooks.releasePickHold();
    }

    const error = await rejection(pending);
    expect(error.code).toBe("cancelled");
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, publishedBefore);
  });
});
