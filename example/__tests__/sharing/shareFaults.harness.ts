import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  waitUntil,
} from "react-native-harness";
import { FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { code, setupCacheRoot } from "../harnessSupport";
import { batchIds, newBatches } from "./sharingHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

// SH10 failure injection that needs no share sheet: a later attachment failing mid-copy
// (the injected write fault is ENOSPC-shaped, so it is also the disk-full case), a failing
// cleanup after a preparation failure, and a persistent sweep error. Every case
// here must reject with zero native share-presentation attempts, including declined or
// fleeting presentations. The sheet-window driver supplies the real-sheet positive control.
// Test sources stay ASCII only.

const HOUR = 60 * 60 * 1000;

const FIRST_TEXT = "first attachment stays whole\n";

const SECOND_TEXT = "second attachment fails at its first write\n";

/** Shares and records the settlement, its error message and every progress report. */
async function share(files: Array<File>) {
  const progress: Array<number> = [];
  let settlements = 0;
  let outcome: string;
  let message = "";

  try {
    await Sharing.share(files, {
      onProgress: (report) => {
        progress.push(report.bytesCopied);
      },
    });
    outcome = "fulfilled";
  } catch (error) {
    outcome = error instanceof FileSystemError ? error.code : String(error);
    message = error instanceof Error ? error.message : String(error);
  }

  settlements += 1;

  return { message, outcome, progress, settlements };
}

describe("SharingTestHooks one-shot faults", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-faults");
  let first: File;
  let second: File;

  beforeAll(async () => {
    first = root.createFile("first.txt");
    await first.writeText(FIRST_TEXT);
    second = root.createFile("second.txt");
    await second.writeText(SECOND_TEXT);
  });

  afterEach(() => {
    SharingTestHooks.reset();
  });

  it("fails a later attachment mid-batch: no sheet, copy error primary, batch removed, originals intact", async () => {
    const before = await batchIds();
    SharingTestHooks.failNextShareCopy(1);

    const result = await share([first, second]);

    expect(result.outcome).toBe("ioError");
    expect(result.message).toContain("Injected share copy failure");
    expect(result.message).not.toContain("share cleanup");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.shareCopyFailureArmed).toBe(false);
    // No report may count a byte of the failed attachment (reports are throttled, so
    // the first attachment's own report may or may not have arrived yet).

    for (const bytes of result.progress) {
      expect(bytes).toBeLessThanOrEqual(FIRST_TEXT.length);
    }

    expect(SharingTestHooks.shareCleanupAttempts).toBe(1);
    expect(SharingTestHooks.shareCleanupFailures).toBe(0);
    await waitUntil(async () => (await newBatches(before)).length === 0, 5000);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(await first.text()).toBe(FIRST_TEXT);
    expect(await second.text()).toBe(SECOND_TEXT);
  });

  it("SH10 disk full: an ENOSPC write rejects ioError once, presents nothing, empties staging and frees the gate", async () => {
    const before = await batchIds();
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    SharingTestHooks.failNextShareCopy(1);

    const result = await share([first, second]);

    // The injected fault is ENOSPC-shaped and takes the same errno mapping a
    // real write failure takes, as picker `failImportWrite` does.
    expect(result.outcome).toBe("ioError");
    expect(result.message).toContain("Injected share copy failure");
    expect(result.message.toLowerCase()).toContain("no space left on device");
    expect(result.message).not.toContain("share cleanup");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.shareCopyFailureArmed).toBe(false);
    expect(SharingTestHooks.shareCleanupAttempts).toBe(1);
    expect(SharingTestHooks.shareCleanupFailures).toBe(0);
    await waitUntil(async () => (await newBatches(before)).length === 0, 5000);
    expect(await newBatches(before)).toEqual([]);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(await first.text()).toBe(FIRST_TEXT);
    expect(await second.text()).toBe(SECOND_TEXT);
  });

  it("fails the first attachment and consumes the arm exactly once", async () => {
    const before = await batchIds();
    SharingTestHooks.failNextShareCopy(0);

    const result = await share([first]);

    expect(result.outcome).toBe("ioError");
    expect(result.message).toContain("Injected share copy failure");
    expect(result.progress).toEqual([]);
    expect(SharingTestHooks.shareCopyFailureArmed).toBe(false);
    await waitUntil(async () => (await newBatches(before)).length === 0, 5000);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
  });

  it("keeps the preparation error primary and appends a failed cleanup; the next sweep removes the batch", async () => {
    const before = await batchIds();
    SharingTestHooks.failNextShareCopy(1);
    SharingTestHooks.failNextShareCleanup();

    const result = await share([first, second]);

    expect(result.outcome).toBe("ioError");
    expect(result.message).toContain("Injected share copy failure");
    expect(result.message).toContain("share cleanup");
    expect(result.message).toContain("Injected share cleanup failure");
    expect(result.message.indexOf("Injected share copy failure")).toBeLessThan(
      result.message.indexOf("Injected share cleanup failure"),
    );
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.shareCopyFailureArmed).toBe(false);
    expect(SharingTestHooks.shareCleanupFailureArmed).toBe(false);
    expect(SharingTestHooks.shareCleanupAttempts).toBe(1);
    expect(SharingTestHooks.shareCleanupFailures).toBe(1);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);

    // The failed cleanup left the batch on disk, recorded `preparing`, for a later sweep.
    const left = await newBatches(before);
    expect(left.length).toBe(1);
    const id = left[0] ?? "";
    await waitUntil(
      async () =>
        (await SharingTestHooks.listBatches()).find((record) => record.id === id)?.pinned === false,
      5000,
    );
    const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === id);
    expect(record?.state).toBe("preparing");

    await SharingTestHooks.sweep(Date.now());
    expect(await newBatches(before)).toEqual([]);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(await first.text()).toBe(FIRST_TEXT);
    expect(await second.text()).toBe(SECOND_TEXT);
  });

  it("rejects the next share before copying when its sweep fails", async () => {
    const before = await batchIds();
    SharingTestHooks.failNextSweep();

    const result = await share([first]);

    expect(result.outcome).toBe("ioError");
    expect(result.message).toContain("Injected share-cache sweep failure");
    expect(result.progress).toEqual([]);
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.sweepFailureArmed).toBe(false);
    expect(SharingTestHooks.shareCleanupFailures).toBe(0);
    expect(await newBatches(before)).toEqual([]);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(await first.text()).toBe(FIRST_TEXT);
  });

  it("fails an injected-clock sweep once and sweeps normally afterwards", async () => {
    const seeded = await SharingTestHooks.seedBatch("presented", Date.now() + HOUR);
    SharingTestHooks.failNextSweep();

    expect(await code(SharingTestHooks.sweep(Date.now() + 2 * HOUR))).toBe("ioError");
    expect(SharingTestHooks.sweepFailureArmed).toBe(false);
    expect(await batchIds()).toContain(seeded);

    await SharingTestHooks.sweep(Date.now() + 2 * HOUR);
    expect(await batchIds()).not.toContain(seeded);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
  });
});
