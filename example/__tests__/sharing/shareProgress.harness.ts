import { beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File, ShareProgress } from "react-native-nitro-file-manager";
import { SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { summarizeProgress } from "../../src/sharing/checks/progressSummary";
import type { ProgressEvent } from "../../src/sharing/checks/progressSummary";
import { setupCacheRoot } from "../harnessSupport";
import {
  declinedAtPresentation,
  gateReleased,
  KNOWN_TOTAL,
  MIXED_TOTAL,
  parkedBeforePresentation,
  setupProgressFixtures,
} from "./shareProgressHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

// AS-7 / SH9 without a share sheet: an abort mid-copy and the final-report batches. The summary
// function itself is tested by Jest (unit/progressSummary.test.ts).
// "Final before host covered" needs a real sheet, so the SharingProgressChecks QA driver keeps it.

const MIB = 1024 * 1024;

/** Large enough that preparation is still copying when the first event's abort lands. */
const LARGE_SIZE = 96 * MIB;

describe("Sharing progress during preparation", () => {
  setupBalancedLifetimeCheck();

  const root = setupCacheRoot("harness-share-progress");
  let large: File;

  beforeAll(async () => {
    large = root.createFile("large.bin");
    const bytes = new Uint8Array(LARGE_SIZE);
    bytes.fill(0x61);
    await large.writeBytes(bytes.buffer);
  });

  it("reports monotonic known-total progress and settles once when aborted mid-copy", async () => {
    const controller = new AbortController();
    const events: Array<ProgressEvent> = [];
    const start = Date.now();
    let settlements = 0;
    let code = "none";

    try {
      await Sharing.share(large, {
        signal: controller.signal,
        onProgress: (progress) => {
          events.push({
            bytesDone: progress.bytesDone,
            totalBytes: progress.totalBytes,
            filesDone: progress.filesDone,
            totalFiles: progress.totalFiles,
            at: Date.now() - start,
          });
          controller.abort();
        },
      });
      settlements += 1;
    } catch (error) {
      settlements += 1;
      code = error instanceof FileSystemError ? error.code : String(error);
    }

    expect(settlements).toBe(1);
    expect(code).toBe("cancelled");
    expect(events.length).toBeGreaterThan(0);

    const summary = summarizeProgress(events, {
      files: 1,
      bytes: LARGE_SIZE,
      totalBytes: LARGE_SIZE,
    });

    expect(summary.bytesMonotonic).toBe(true);
    expect(summary.filesMonotonic).toBe(true);
    expect(summary.totalFiles).toBe("1");
    expect(summary.totalBytes).toBe(String(LARGE_SIZE));
    expect(summary.throttled).toBe(true);
    // Aborted before the copy finished, so no complete report may appear.
    expect(summary.completeReported).toBe(false);
    expect(await gateReleased()).toBe(true);
    expect(large.size).toBe(LARGE_SIZE);
  });
});

describe("AS-7 / SH9: batch totals and the complete report without a share sheet", () => {
  setupBalancedLifetimeCheck();

  const fixtures = setupProgressFixtures();
  const { known, zeroOnly, mixed } = fixtures;

  it("AS-7: the owned fixtures have the sizes the totals are computed from", () => {
    expect([fixtures.a.size, fixtures.b.size, fixtures.c.size]).toEqual([
      4_194_304, 4_195_328, 4_196_352,
    ]);
    expect(fixtures.zero.size).toBe(0);
    // The totals the retired flows echoed.
    expect(KNOWN_TOTAL).toBe(12_585_984);
    expect(MIXED_TOTAL).toBe(8_389_632);
  });

  it("AS-7 known total: three large files carry totalBytes 12585984 and totalFiles 3, monotonic, up to the pre-presentation hold; abort settles once and nothing is presented", async () => {
    await parkedBeforePresentation(known());
  });

  it("AS-7 known total: the complete report (12585984 bytes, 3 files) arrives before the declined presentation and no later event changes it", async () => {
    await declinedAtPresentation(known());
  });

  it("AS-7 zero-byte: one empty file carries totalBytes 0 and totalFiles 1 at the pre-presentation hold; abort settles once and nothing is presented", async () => {
    await parkedBeforePresentation(zeroOnly());
  });

  it("AS-7 zero-byte: the complete report (0 bytes, 1 file) arrives before the declined presentation and no later event changes it", async () => {
    await declinedAtPresentation(zeroOnly());
  });

  it("AS-7 mixed: large A, zero-byte, large B carry totalBytes 8389632 and totalFiles 3, monotonic, up to the pre-presentation hold; abort settles once and nothing is presented", async () => {
    await parkedBeforePresentation(mixed());
  });

  it("AS-7 mixed: the complete report (8389632 bytes, 3 files) arrives before the declined presentation and no later event changes it", async () => {
    await declinedAtPresentation(mixed());
  });

  it("the complete report gives bytesDone as totalBytes when the estimate made before copying was off", async () => {
    const excess = 4096;
    const events: Array<ShareProgress> = [];
    let code = "fulfilled";
    SharingTestHooks.overstateNextShareEstimate(excess);
    SharingTestHooks.declineNextSharePresentation();

    try {
      await Sharing.share(known().files, {
        onProgress: (progress) => {
          events.push({ ...progress });
        },
      });
    } catch (error) {
      code = error instanceof FileSystemError ? error.code : String(error);
    }

    expect(code).toBe("ioError");
    expect(events.length).toBeGreaterThan(1);
    // The first update carries the wrong estimate, so the seam took effect.
    expect(events[0]?.totalBytes).toBe(KNOWN_TOTAL + excess);
    const last = events.at(-1);
    expect(last?.filesDone).toBe(3);
    expect(last?.bytesDone).toBe(KNOWN_TOTAL);
    expect(last?.totalBytes).toBe(last?.bytesDone);
    expect(await gateReleased()).toBe(true);
  });
});
