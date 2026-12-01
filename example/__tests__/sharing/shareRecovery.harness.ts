import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  waitUntil,
} from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";
import type { ShareBatchRecord } from "react-native-nitro-file-manager/src/testing";

import { code, codeOfSync, setupCacheRoot } from "../harnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

// AS-6 / SH7 and AS-9 / SH12 invariants that need no share sheet: the preparation hold,
// share-cache inspection and the retention sweep with an injected clock. The kill and
// relaunch legs live in the SharingRecoveryChecks QA driver. Test sources stay ASCII only.

const HOUR = 60 * 60 * 1000;

const LIFETIME = 24 * HOUR;

/** Generous: a hold that is never released fails its share after this long. */
const HOLD_TIMEOUT = 30_000;

const SEEDED_TEXT = "seeded share batch\n";

async function batch(id: string): Promise<ShareBatchRecord | undefined> {
  return (await SharingTestHooks.listBatches()).find((record) => record.id === id);
}

async function removed(id: string): Promise<boolean> {
  return (await batch(id)) === undefined;
}

/** Starts a share and counts its settlements, so a second settlement would show. */
function tracked(file: File, signal: AbortSignal) {
  const counter = { settlements: 0 };

  const settled = (async () => {
    try {
      await Sharing.share(file, { signal });
      counter.settlements += 1;

      return "fulfilled";
    } catch (error) {
      counter.settlements += 1;

      return error instanceof FileSystemError ? error.code : String(error);
    }
  })();

  return { counter, settled };
}

describe("SharingTestHooks hold", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-recovery");
  let file: File;

  beforeAll(async () => {
    file = root.createFile("source.txt");
    await file.writeText("share recovery source\n");
  });

  afterEach(() => {
    SharingTestHooks.reset();
  });

  it("waiting for an armed hold that is never reached fails rather than passes", async () => {
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    expect(await code(SharingTestHooks.awaitHold(100))).toBe("ioError");
    SharingTestHooks.releaseHold();
    expect(SharingTestHooks.holdStatus.state).toBe("idle");
  });

  it("rejects cancelled once when aborted mid-preparation and leaves no staging after release", async () => {
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const controller = new AbortController();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      expect(held.state).toBe("held");
      expect(held.stage).toBe("before-first-read");
      id = held.batchId ?? "";
      expect(id.length).toBeGreaterThan(0);

      const record = await batch(id);
      expect(record?.state).toBe("preparing");
      expect(record?.pinned).toBe(true);
      expect(record?.itemCount).toBe(0);
      expect(await PickerTestHooks.hasPresentation()).toBe(true);

      controller.abort();
      // The worker is still parked: the rejection and the gate release must not wait for it.
      expect(await share.settled).toBe("cancelled");
      expect(share.counter.settlements).toBe(1);
      expect(SharingTestHooks.holdStatus.state).toBe("held");
      await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
      expect(await batch(id)).toBeDefined();
    } finally {
      SharingTestHooks.releaseHold();
    }

    expect(SharingTestHooks.holdStatus.state).toBe("released");
    await waitUntil(() => removed(id), 5000);
    expect(share.counter.settlements).toBe(1);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(await file.text()).toBe("share recovery source\n");
  });

  it("holds an armed batch before presentation; abort still wins and cleans up", async () => {
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const controller = new AbortController();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      expect(held.stage).toBe("before-presentation");
      id = held.batchId ?? "";

      const record = await batch(id);
      expect(record?.state).toBe("armed");
      expect(record?.pinned).toBe(true);
      expect(record?.itemCount).toBe(1);

      controller.abort();
      expect(await share.settled).toBe("cancelled");
    } finally {
      SharingTestHooks.releaseHold();
    }

    await waitUntil(() => removed(id), 5000);
    expect(share.counter.settlements).toBe(1);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
  });

  it("arms the after-presentation stage, which a share failing before presentation never reaches", async () => {
    SharingTestHooks.holdNextShare("after-presentation", HOLD_TIMEOUT);
    expect(SharingTestHooks.holdStatus.state).toBe("armed");
    expect(SharingTestHooks.holdStatus.stage).toBe("after-presentation");

    // The stage lies past the copy: an injected copy failure settles the share while the
    // hold stays armed and unreached.
    SharingTestHooks.failNextShareCopy(0);
    const share = tracked(file, new AbortController().signal);
    expect(await share.settled).toBe("ioError");
    expect(share.counter.settlements).toBe(1);
    expect(SharingTestHooks.holdStatus.state).toBe("armed");
    expect(await code(SharingTestHooks.awaitHold(200))).toBe("ioError");
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);

    SharingTestHooks.releaseHold();
    expect(SharingTestHooks.holdStatus.state).toBe("idle");
  });

  it("arms a release on the next presentation only while a share is held", async () => {
    expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(false);
    expect(codeOfSync(() => SharingTestHooks.releaseHoldOnNextPresentation())).toBe(
      "invalidArgument",
    );
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    expect(codeOfSync(() => SharingTestHooks.releaseHoldOnNextPresentation())).toBe(
      "invalidArgument",
    );
    expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(false);

    const controller = new AbortController();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      controller.abort();
      expect(await share.settled).toBe("cancelled");

      SharingTestHooks.releaseHoldOnNextPresentation();
      expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(true);

      // A share that fails before presenting is not a presentation: the old share stays held.
      SharingTestHooks.failNextShareCopy(0);
      const failing = tracked(file, new AbortController().signal);
      expect(await failing.settled).toBe("ioError");
      expect(SharingTestHooks.holdStatus.state).toBe("held");
      expect(SharingTestHooks.holdStatus.batchId).toBe(id);
      expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(true);
    } finally {
      SharingTestHooks.releaseHold();
    }

    // A manual release clears the pending automatic one.
    expect(SharingTestHooks.holdStatus.state).toBe("released");
    expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(false);
    await waitUntil(() => removed(id), 5000);
    expect(share.counter.settlements).toBe(1);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);

    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const second = new AbortController();
    const again = tracked(file, second.signal);

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      second.abort();
      expect(await again.settled).toBe("cancelled");
      SharingTestHooks.releaseHoldOnNextPresentation();
      // reset() both releases the parked share and clears the pending release.
      SharingTestHooks.reset();
      expect(SharingTestHooks.releaseOnNextPresentationArmed).toBe(false);
      expect(SharingTestHooks.holdStatus.state).toBe("idle");
    } finally {
      SharingTestHooks.releaseHold();
    }

    await waitUntil(() => removed(id), 5000);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
  });

  it("fails a forgotten hold with ioError after its timeout and discards the batch", async () => {
    SharingTestHooks.holdNextShare("before-first-read", 300);
    const share = tracked(file, new AbortController().signal);
    const held = await SharingTestHooks.awaitHold(10_000);
    const id = held.batchId ?? "";

    expect(await share.settled).toBe("ioError");
    expect(share.counter.settlements).toBe(1);
    expect(SharingTestHooks.holdStatus.state).toBe("timed-out");
    await waitUntil(() => removed(id), 5000);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
  });
});

describe("SharingTestHooks share-cache inspection and clocked sweep", () => {
  setupBalancedLifetimeCheck();

  const seeded: Array<string> = [];

  const seed = async (...args: Parameters<typeof SharingTestHooks.seedBatch>) => {
    const id = await SharingTestHooks.seedBatch(...args);
    seeded.push(id);

    return id;
  };

  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(async () => {
    SharingTestHooks.reset();

    for (const id of seeded) {
      const record = await batch(id);

      if (record !== undefined) {
        await FileSystem.createDirectory(record.uri).remove();
      }
    }
  });

  it("reports the staging directory and every seeded record from native persistence", async () => {
    expect(SharingTestHooks.stagingDirectory.startsWith("file://")).toBe(true);
    expect(SharingTestHooks.stagingDirectory.endsWith("/nfm-sharing-v1/")).toBe(true);

    const expiresAt = Date.now() + HOUR;
    const presented = await seed("presented", expiresAt);
    const armed = await seed("armed");
    const preparing = await seed("preparing");
    const unrecorded = await seed("unrecorded");

    const expected = [
      [presented, "presented"],
      [armed, "armed"],
      [preparing, "preparing"],
      [unrecorded, "unrecorded"],
    ] as const;

    for (const [id, state] of expected) {
      const record = await batch(id);
      expect(record?.state).toBe(state);
      expect(record?.pinned).toBe(false);
      expect(record?.itemCount).toBe(1);
      expect(record?.uri).toBe(`${SharingTestHooks.stagingDirectory}${id}/`);
      expect(record?.modifiedAt).toBeGreaterThan(0);
      expect(await FileSystem.createFile(`${record?.uri}0/seeded.txt`).text()).toBe(SEEDED_TEXT);
    }

    expect(Math.abs(((await batch(presented))?.expiresAt ?? 0) - expiresAt)).toBeLessThan(1);
    expect((await batch(armed))?.expiresAt).toBeUndefined();
  });

  it("rejects inconsistent seeds", async () => {
    expect(await code(SharingTestHooks.seedBatch("presented"))).toBe("invalidArgument");
    expect(await code(SharingTestHooks.seedBatch("armed", Date.now()))).toBe("invalidArgument");
  });

  it("preserves a presented batch expiry and bytes on the next sweep without renewing its grace", async () => {
    const expiresAt = Date.now() + LIFETIME;
    const id = await seed("presented", expiresAt);
    const before = await batch(id);
    const source = FileSystem.createFile(`${before?.uri}0/seeded.txt`);

    expect(before?.pinned).toBe(false);
    expect(await source.text()).toBe(SEEDED_TEXT);
    await SharingTestHooks.sweep(expiresAt - HOUR);
    const after = await batch(id);

    expect(after?.state).toBe("presented");
    expect(after?.expiresAt).toBe(before?.expiresAt);
    expect(after?.itemCount).toBe(1);
    expect(await source.text()).toBe(SEEDED_TEXT);
    await SharingTestHooks.sweep(expiresAt + 1);
    expect(await removed(id)).toBe(true);
  });

  it("keeps fresh and pinned batches, removes expired and abandoned ones, renews armed", async () => {
    const now = Date.now();
    const sweepAt = now + 25 * HOUR;

    // Seeded first: the held share below runs its own wall-clock sweep before the hold,
    // which must not see the abandoned seeds that the clocked sweep is meant to remove.
    const pinned = await seed("presented", now + LIFETIME);
    const pinnedRecord = await batch(pinned);
    const source = FileSystem.createFile(`${pinnedRecord?.uri}0/seeded.txt`);

    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const controller = new AbortController();
    const share = tracked(source, controller.signal);
    let shareBatch = "";

    try {
      shareBatch = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      expect((await batch(pinned))?.pinned).toBe(true);

      const fresh = await seed("presented", now + 26 * HOUR);
      const expired = await seed("presented", now + LIFETIME);
      const armed = await seed("armed");
      const preparing = await seed("preparing");
      const unrecorded = await seed("unrecorded");

      await SharingTestHooks.sweep(sweepAt);

      expect((await batch(fresh))?.state).toBe("presented");
      expect(await removed(expired)).toBe(true);
      expect(await removed(preparing)).toBe(true);
      expect(await removed(unrecorded)).toBe(true);

      const renewed = await batch(armed);
      expect(renewed?.state).toBe("presented");
      expect(Math.abs((renewed?.expiresAt ?? 0) - (sweepAt + LIFETIME))).toBeLessThan(1);

      // Expired by the injected clock, but a live share reads its source from it.
      expect((await batch(pinned))?.state).toBe("presented");
      expect((await batch(shareBatch))?.state).toBe("preparing");

      controller.abort();
      expect(await share.settled).toBe("cancelled");
    } finally {
      SharingTestHooks.releaseHold();
    }

    await waitUntil(() => removed(shareBatch), 5000);
    await waitUntil(async () => (await batch(pinned))?.pinned === false, 5000);
    await SharingTestHooks.sweep(sweepAt);
    expect(await removed(pinned)).toBe(true);
    expect(share.counter.settlements).toBe(1);
  });

  // AS-10 follow-up (September 24, 2026): a driver polling listBatches() while the worker
  // wrote a batch's expiry could leave that batch `armed` with no expiry. A record write
  // must survive a concurrent inspection of the same marker.
  it("keeps every record written by a sweep while the cache is inspected concurrently", async () => {
    const sweepAt = Date.now() + 25 * HOUR;
    const armed: Array<string> = [];

    for (let index = 0; index < 32; index += 1) {
      armed.push(await seed("armed"));
    }

    let sweeping = true;

    const sweep = SharingTestHooks.sweep(sweepAt).finally(() => {
      sweeping = false;
    });

    let reads = 0;

    // oxlint-disable-next-line no-unmodified-loop-condition -- the sweep's finally callback clears it.
    while (sweeping) {
      await SharingTestHooks.listBatches();
      reads += 1;
    }

    await sweep;
    expect(reads).toBeGreaterThan(0);

    for (const id of armed) {
      const renewed = await batch(id);
      expect(renewed?.state).toBe("presented");
      expect(Math.abs((renewed?.expiresAt ?? 0) - (sweepAt + LIFETIME))).toBeLessThan(1);
    }
  });

  it("omits batches removed by a concurrent sweep without rejecting inspection", async () => {
    for (let round = 0; round < 4; round += 1) {
      const abandoned: Array<string> = [];

      for (let index = 0; index < 64; index += 1) {
        abandoned.push(await seed("preparing"));
      }

      let sweeping = true;
      let reads = 0;

      const sweep = SharingTestHooks.sweep(Date.now()).finally(() => {
        sweeping = false;
      });

      const inspections = Array.from({ length: 4 }, async () => {
        // oxlint-disable-next-line no-unmodified-loop-condition -- the sweep's finally callback clears it.
        while (sweeping) {
          await SharingTestHooks.listBatches();
          reads += 1;
        }
      });

      await Promise.all([sweep, ...inspections]);
      expect(reads).toBeGreaterThan(0);
      const remaining = await SharingTestHooks.listBatches();

      expect(remaining.filter((record) => abandoned.includes(record.id))).toEqual([]);
    }
  });

  it("rejects an existing non-directory batch entry", async () => {
    const entry = FileSystem.createFile(
      `${SharingTestHooks.stagingDirectory}00000000-0000-0000-0000-000000000094`,
    );

    try {
      await entry.writeText("invalid batch");
      expect(await code(SharingTestHooks.listBatches())).toBe("ioError");
    } finally {
      await entry.remove({ idempotent: true });
    }
  });
});
