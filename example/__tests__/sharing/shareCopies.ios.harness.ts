import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  waitUntil,
} from "react-native-harness";
import { FileSystem, Picker, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { BACKING, sourceUri } from "../picker/pickerHarnessSupport";
import { batchIds, settle } from "./sharingHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * AS-1 and AS-5 on iOS without a share sheet (ADR-0025). Android proves both end to end with
 * the in-repo receiver (shareReceiver.android); iOS has no receiver, so these cases read the
 * staged copies the library hands the sheet straight from the share cache.
 *
 * - AS-1: `failNextActivityCompletion()` takes the accepted presentation path with no sheet,
 *   and the `after-presentation` hold parks the share there, after the complete report and
 *   before settlement. The originals are deleted while it is parked.
 * - AS-5: a `before-presentation` hold exposes the staged copies of every source kind, and
 *   `declineNextSharePresentation()` ends the share with no sheet once they are read.
 *
 * Expected names, bytes and types come from the fixture constants below. Source ASCII only.
 */
const DAY = 24 * 60 * 60 * 1000;

const HOLD_TIMEOUT = 30_000;

const AS1_REPORT = "AS-1 report, deleted before settle.\n";

const AS5_PICKED_REPORT = "AS-5 picked report\n";

const AS5_PICKED_NOTES = "AS-5 picked notes, no ext\n";

const AS5_OWNED_NOTES = "AS-5 owned notes.\n";

const LARGE_SIZE = 16 * 1024 * 1024;

/** The batch directory the held share owns, as a `file://` URI ending in `/`. */
async function heldBatchUri(id: string): Promise<string> {
  const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === id);

  if (record === undefined) {
    throw new Error(`batch ${id} is not in the share cache`);
  }

  return record.uri;
}

/** The staged copy of attachment `index`, at `<batch>/<index>/<name>`. */
function stagedCopy(batchUri: string, index: number, name: string): File {
  return FileSystem.createFile(`${batchUri}${index}/${name}`);
}

async function pickOpen(relativePath: string): Promise<File> {
  PickerTestHooks.scriptNextSelection([sourceUri(relativePath)], false);
  const picked = await Picker.pickFile({ mode: "open" });

  if (picked === undefined) {
    throw new Error(`expected ${relativePath} to be picked`);
  }

  return picked;
}

describe("AS-1 / AS-5 (iOS): staged share copies without a share sheet", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
    PickerTestHooks.reset();
  });

  afterAll(async () => {
    SharingTestHooks.reset();
    PickerTestHooks.reset();
    await FileSystem.createDirectory(BACKING).remove({ idempotent: true });
  });

  const root = setupCacheRoot("harness-share-copies");

  afterEach(() => {
    SharingTestHooks.releaseHold();
    SharingTestHooks.reset();
    PickerTestHooks.reset();
  });

  it("AS-1: originals deleted after the complete report and before settlement leave the staged copies intact", async () => {
    const report = root.createFile("as1-report.txt");
    await report.writeText(AS1_REPORT);
    const empty = root.createFile("as1-empty.txt");
    await empty.writeText("");
    const reported: Array<{ filesCopied: number; totalFiles: number }> = [];

    SharingTestHooks.failNextActivityCompletion();
    SharingTestHooks.holdNextShare("after-presentation", HOLD_TIMEOUT);

    const pending = settle(
      Sharing.share([report, empty], {
        onProgress: (progress) => {
          reported.push({ filesCopied: progress.filesCopied, totalFiles: progress.totalFiles });
        },
      }),
    );

    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      expect(held.stage).toBe("after-presentation");
      id = held.batchId ?? "";
      expect(id.length).toBeGreaterThan(0);
      // The complete report came before the presentation the share is parked behind.
      await waitUntil(() => reported.at(-1)?.filesCopied === 2, 5000);
      expect(reported.at(-1)?.totalFiles).toBe(2);

      await report.remove();
      await empty.remove();
      expect(report.exists).toBe(false);
      expect(empty.exists).toBe(false);
    } finally {
      SharingTestHooks.releaseHold();
    }

    // The injected activity error settles the share; the presented batch stays for retention.
    const result = await pending;
    expect(result.outcome).toBe("unknown");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.lastSharePresentation?.items.map((item) => item.name)).toEqual([
      "as1-report.txt",
      "as1-empty.txt",
    ]);

    await waitUntil(
      async () =>
        (await SharingTestHooks.listBatches()).find((record) => record.id === id)?.pinned === false,
      5000,
    );
    const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === id);
    expect(record?.state).toBe("presented");
    const batchUri = await heldBatchUri(id);
    expect(await stagedCopy(batchUri, 0, "as1-report.txt").text()).toBe(AS1_REPORT);
    expect(stagedCopy(batchUri, 1, "as1-empty.txt").size).toBe(0);

    await SharingTestHooks.sweep((record?.expiresAt ?? Date.now() + DAY) + 1);
    expect(await batchIds()).not.toContain(id);
  });

  it("AS-5: picked, extensionless, large and bundled sources are staged before presenting", async () => {
    const backing = FileSystem.createDirectory(BACKING);
    await backing.remove({ idempotent: true });
    backing.create();
    const folder = backing.createDirectory("as5");
    await folder.createFile("as5-report.txt").writeText(AS5_PICKED_REPORT);
    await folder.createFile("as5-picked-notes").writeText(AS5_PICKED_NOTES);
    const pickedReport = await pickOpen("as5/as5-report.txt");
    const pickedNotes = await pickOpen("as5/as5-picked-notes");

    const ownedNotes = root.createFile("as5-notes");
    await ownedNotes.writeText(AS5_OWNED_NOTES);
    const large = root.createFile("as5-large.txt");
    const bytes = new Uint8Array(LARGE_SIZE);
    bytes.fill(0x4c);
    await large.writeBytes(bytes.buffer);

    const asset = FileSystem.createFile(`${FileSystem.bundleDirectory}Info.plist`);
    const sources = [pickedReport, pickedNotes, ownedNotes, large, asset];

    const names = [
      "as5-report.txt",
      "as5-picked-notes",
      "as5-notes",
      "as5-large.txt",
      "Info.plist",
    ];

    const types = ["text/plain", undefined, undefined, "text/plain"];
    expect(asset.size).toBeGreaterThan(0);
    const sizes = [19, 26, 18, LARGE_SIZE, asset.size];
    expect(sources.map((source) => source.basename)).toEqual(names);
    expect(sources.slice(0, 4).map((source) => source.type)).toEqual(types);
    expect(sources.map((source) => source.size)).toEqual(sizes);
    const hashes = await Promise.all(sources.map((source) => source.hash("sha256")));

    SharingTestHooks.declineNextSharePresentation();
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const pending = settle(Sharing.share(sources));
    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      id = held.batchId ?? "";
      const batchUri = await heldBatchUri(id);
      const copies = names.map((name, index) => stagedCopy(batchUri, index, name));
      expect(copies.map((copy) => copy.size)).toEqual(sizes);
      expect(await Promise.all(copies.map((copy) => copy.hash("sha256")))).toEqual(hashes);
      expect(await copies[0]?.text()).toBe(AS5_PICKED_REPORT);
      expect(await copies[1]?.text()).toBe(AS5_PICKED_NOTES);
    } finally {
      SharingTestHooks.releaseHold();
    }

    const result = await pending;
    expect(result.outcome).toBe("ioError");
    expect(result.settlements).toBe(1);
    // An attachment with no known type omits mimeType, as the extensionless originals have none.
    const items = SharingTestHooks.lastSharePresentation?.items;
    expect(items?.map((item) => item.name)).toEqual(names);
    expect(items?.slice(0, 4)).toEqual([
      { name: "as5-report.txt", mimeType: "text/plain" },
      { name: "as5-picked-notes" },
      { name: "as5-notes" },
      { name: "as5-large.txt", mimeType: "text/plain" },
    ]);
    expect(await Promise.all(sources.map((source) => source.hash("sha256")))).toEqual(hashes);
    await waitUntil(async () => !(await batchIds()).includes(id), 5000);
  });
});
