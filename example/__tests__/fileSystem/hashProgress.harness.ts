import { beforeAll, describe, expect, it } from "react-native-harness";
import type { File } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeCancelledAtHold,
  observeHash,
} from "./byteProgressHarnessSupport";

const MIB = 1024 * 1024;

/** Many 64 KiB chunks, and not a whole number of them, so the last chunk is short. */
const SIZE = 8 * MIB + 123;

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("Hash progress", () => {
  const root = setupCacheRoot("harness-hash-progress");
  let large: File;
  let empty: File;

  beforeAll(async () => {
    large = root.createFile("large.bin");
    const bytes = new Uint8Array(SIZE);
    bytes.fill(0x61);
    await large.writeBytes(bytes.buffer);
    empty = root.createFile("empty.bin");
    await empty.writeText("");
  });

  it("reports bytes that never go down and a final update equal to the size, for direct and listed files", async () => {
    const digest = await large.hash("sha256");
    const listed = (await root.list()).find((entry) => entry.basename === large.basename);

    if (listed === undefined || listed.isDirectory) {
      throw new Error("Missing listed file");
    }

    for (const file of [large, listed]) {
      const observed = observeHash(file);
      expect(await observed.result).toBe(digest);
      expectThrottledUpdates(observed, SIZE, SIZE);
      expectFinalUpdate(observed, SIZE);
      await expectNothingAfterSettle(observed, large);
    }
  });

  it("reports one final update of zero bytes for an empty file", async () => {
    const observed = observeHash(empty);
    expect(await observed.result).toBe(EMPTY_SHA256);
    expect(observed.events).toEqual([{ bytesDone: 0, totalBytes: 0 }]);
    await expectNothingAfterSettle(observed, empty);
  });

  it("sends no final update, and nothing after it rejects, when cancelled at the hold", async () => {
    const observed = await observeCancelledAtHold((options) => large.hash("sha256", options));
    // The first chunk always reports (the throttle starts open) before the worker parks, and JS
    // receives it ahead of the rejection.
    expect(observed.events.length).toBeGreaterThan(0);
    expectThrottledUpdates(observed, SIZE, SIZE);
    expect(observed.events.filter((event) => event.bytesDone >= SIZE)).toEqual([]);
    await expectNothingAfterSettle(observed, large);
  });

  it("sends no update for an empty file cancelled at the hold before its commit", async () => {
    const observed = await observeCancelledAtHold((options) => empty.hash("sha256", options));
    expect(observed.events).toEqual([]);
    await expectNothingAfterSettle(observed, empty);
  });

  it("sends no final update, and nothing after it fails, when the hold times out", async () => {
    FileSystemTestHooks.holdNextRequest(100);
    const observed = observeHash(large);

    try {
      expect(await observed.result).toBe("ioError");
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }

    expect(observed.events.length).toBeGreaterThan(0);
    expectThrottledUpdates(observed, SIZE, SIZE);
    expect(observed.events.filter((event) => event.bytesDone >= SIZE)).toEqual([]);
    await expectNothingAfterSettle(observed, large);
  });
});
