import { afterAll, afterEach, beforeAll, expect, waitUntil } from "react-native-harness";
import { FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { summarizeProgress } from "../../src/sharing/checks/progressSummary";
import type { ProgressEvent, ProgressExpectation } from "../../src/sharing/checks/progressSummary";
import { setupCacheRoot } from "../harnessSupport";

// Batch fixtures and the parked and declined runs for the shareProgress suites.

/** True if the presentation gate frees within 2 s. Native cleanup can finish after the share. */
export async function gateReleased(): Promise<boolean> {
  try {
    return await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), {
      timeout: 2000,
    });
  } catch {
    return false;
  }
}

/**
 * Both platforms emit the final report after the `before-presentation` hold, so parked and
 * declined runs see it with no sheet. Expected totals come from these fixtures, not the library.
 */

const HOLD_TIMEOUT = 30_000;

/** The driver's large fixtures: 1024-byte blocks of one ASCII letter, three distinct sizes. */
const BLOCK = 1024;

const LARGE_FIXTURES = [
  { name: "progress-a.txt", letter: 0x41, blocks: 4096 },
  { name: "progress-b.txt", letter: 0x42, blocks: 4097 },
  { name: "progress-c.txt", letter: 0x43, blocks: 4098 },
] as const;

const ZERO_NAME = "progress-zero.txt";

const largeSize = (fixture: (typeof LARGE_FIXTURES)[number]): number => fixture.blocks * BLOCK;

/** 4194304 + 4195328 + 4196352. */
export const KNOWN_TOTAL = LARGE_FIXTURES.reduce((sum, fixture) => sum + largeSize(fixture), 0);

/** 4194304 + 4195328: large A and large B around the zero-byte file. */
export const MIXED_TOTAL = largeSize(LARGE_FIXTURES[0]) + largeSize(LARGE_FIXTURES[1]);

const totalBytesText = (value: number | undefined) =>
  value === undefined ? "undefined" : String(value);

export type Batch = {
  files: Array<File>;
  /** Item names in request order, as the presentation record lists them. */
  names: Array<string>;
  expected: ProgressExpectation;
};

type Observed = {
  events: Array<ProgressEvent>;
  /** The outcome code: `fulfilled` or the FileSystemError code. */
  settled: Promise<string>;
  outcome: { settlements: number; settledAt: number; eventsAtSettle: number };
};

/** Starts a share, records every progress event with its arrival time, and counts settlements. */
function observe(files: Array<File>, signal: AbortSignal): Observed {
  const events: Array<ProgressEvent> = [];
  const outcome = { settlements: 0, settledAt: -1, eventsAtSettle: 0 };
  const start = Date.now();

  const settled = (async () => {
    let code = "fulfilled";

    try {
      await Sharing.share(files, {
        signal,
        onProgress: (progress) => {
          events.push({
            bytesCopied: progress.bytesCopied,
            totalBytes: progress.totalBytes,
            filesCopied: progress.filesCopied,
            totalFiles: progress.totalFiles,
            at: Date.now() - start,
          });
        },
      });
      outcome.settlements += 1;
    } catch (error) {
      outcome.settlements += 1;
      code = error instanceof FileSystemError ? error.code : String(error);
    }

    outcome.settledAt = Date.now() - start;
    outcome.eventsAtSettle = events.length;

    return code;
  })();

  return { events, settled, outcome };
}

/** The totals every event must carry and the ordering every event list must keep. */
function expectTotals(events: ReadonlyArray<ProgressEvent>, expected: ProgressExpectation) {
  expect(events.length).toBeGreaterThan(0);
  const summary = summarizeProgress(events, expected);
  expect(summary.bytesMonotonic).toBe(true);
  expect(summary.filesMonotonic).toBe(true);
  expect(summary.totalFilesConstant).toBe(true);
  expect(summary.totalFiles).toBe(String(expected.files));
  expect(summary.totalBytes).toBe(totalBytesText(expected.totalBytes));
  expect(summary.totalBytesExpected).toBe(true);
  expect(summary.throttled).toBe(true);

  for (const event of events) {
    expect(event.bytesCopied).toBeLessThanOrEqual(expected.bytes);
    expect(event.filesCopied).toBeLessThanOrEqual(expected.files);
  }

  return summary;
}

/** Parks the batch at `before-presentation`, checks the events seen so far, then aborts. */
export async function parkedBeforePresentation(batch: Batch): Promise<void> {
  const attemptsBefore = SharingTestHooks.sharePresentationAttempts;
  SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
  const controller = new AbortController();
  const share = observe(batch.files, controller.signal);
  let id = "";

  try {
    const held = await SharingTestHooks.awaitHold(10_000);
    expect(held.stage).toBe("before-presentation");
    id = held.batchId ?? "";
    expect(id.length).toBeGreaterThan(0);

    const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === id);
    expect(record?.state).toBe("armed");
    expect(record?.itemCount).toBe(batch.expected.files);

    // The first write or an empty file always emits (the 100 ms throttle starts at zero), but JS
    // can get the event a tick after the worker parks.
    await waitUntil(() => share.events.length > 0, 5000);
    expectTotals(share.events.slice(), batch.expected);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(attemptsBefore);

    controller.abort();
    expect(await share.settled).toBe("cancelled");
  } finally {
    // An abort before the release keeps a failed assertion from presenting the sheet.
    controller.abort();
    SharingTestHooks.releaseHold();
  }

  expect(share.outcome.settlements).toBe(1);
  await waitUntil(
    async () => (await SharingTestHooks.listBatches()).every((entry) => entry.id !== id),
    5000,
  );
  // An aborted share never reaches the presentation step, which counts only after its abort check.
  expect(SharingTestHooks.sharePresentationAttempts).toBe(attemptsBefore);
  expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
  expect(await gateReleased()).toBe(true);
}

/** Runs the batch through the final report and a declined presentation, so no sheet appears. */
export async function declinedAtPresentation(batch: Batch): Promise<void> {
  const attemptsBefore = SharingTestHooks.sharePresentationAttempts;
  const batchesBefore = new Set((await SharingTestHooks.listBatches()).map((entry) => entry.id));
  SharingTestHooks.declineNextSharePresentation();
  expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(true);
  const share = observe(batch.files, new AbortController().signal);

  expect(await share.settled).toBe("ioError");
  expect(share.outcome.settlements).toBe(1);
  expect(SharingTestHooks.sharePresentationDeclineArmed).toBe(false);
  // The presentation was attempted once, after the final report, and the seam refused it.
  expect(SharingTestHooks.sharePresentationAttempts).toBe(attemptsBefore + 1);
  const presentation = SharingTestHooks.lastSharePresentation;
  expect(presentation?.kind).toBe("share");
  expect(presentation?.items.map((item) => item.name)).toEqual(batch.names);

  // Only events before settlement count: a complete report there came before any sheet could show.
  const before = share.events.slice(0, share.outcome.eventsAtSettle);
  const summary = expectTotals(before, batch.expected);
  expect(summary.completeReported).toBe(true);
  expect(summary.completeAt !== undefined && summary.completeAt <= share.outcome.settledAt).toBe(
    true,
  );
  expect(summary.unchangedAfterComplete).toBe(true);
  const last = before.at(-1);
  expect(last?.filesCopied).toBe(batch.expected.files);
  expect(last?.bytesCopied).toBe(batch.expected.bytes);

  await waitUntil(
    async () =>
      (await SharingTestHooks.listBatches()).every((entry) => batchesBefore.has(entry.id)),
    5000,
  );
  expect(await gateReleased()).toBe(true);
}

export type ProgressFixtures = {
  readonly a: File;
  readonly b: File;
  readonly c: File;
  readonly zero: File;
  known(): Batch;
  zeroOnly(): Batch;
  mixed(): Batch;
};

const ascii = (fixture: (typeof LARGE_FIXTURES)[number]) => {
  const bytes = new Uint8Array(largeSize(fixture));
  bytes.fill(fixture.letter);

  return bytes.buffer;
};

/**
 * Registers the batch fixtures' hooks and returns the fixtures. Call it once inside a `describe`,
 * after `setupBalancedLifetimeCheck()`.
 */
export function setupProgressFixtures(): ProgressFixtures {
  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-progress-batches");

  let a: File;
  let b: File;
  let c: File;
  let zero: File;

  beforeAll(async () => {
    a = root.createFile(LARGE_FIXTURES[0].name);
    await a.writeBytes(ascii(LARGE_FIXTURES[0]));
    b = root.createFile(LARGE_FIXTURES[1].name);
    await b.writeBytes(ascii(LARGE_FIXTURES[1]));
    c = root.createFile(LARGE_FIXTURES[2].name);
    await c.writeBytes(ascii(LARGE_FIXTURES[2]));
    zero = root.createFile(ZERO_NAME);
    await zero.writeText("");
  });

  afterEach(() => {
    SharingTestHooks.reset();
  });

  return {
    get a() {
      return a;
    },
    get b() {
      return b;
    },
    get c() {
      return c;
    },
    get zero() {
      return zero;
    },
    known: () => ({
      files: [a, b, c],
      names: LARGE_FIXTURES.map((fixture) => fixture.name),
      expected: { files: 3, bytes: KNOWN_TOTAL, totalBytes: KNOWN_TOTAL },
    }),
    zeroOnly: () => ({
      files: [zero],
      names: [ZERO_NAME],
      expected: { files: 1, bytes: 0, totalBytes: 0 },
    }),
    mixed: () => ({
      files: [a, zero, b],
      names: [LARGE_FIXTURES[0].name, ZERO_NAME, LARGE_FIXTURES[1].name],
      expected: { files: 3, bytes: MIXED_TOTAL, totalBytes: MIXED_TOTAL },
    }),
  };
}
