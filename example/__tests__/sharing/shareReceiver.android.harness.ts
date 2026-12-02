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
import type { File, ShareResult } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  RECEIVER,
  awaitGateFree,
  awaitReceived,
  readReceived,
  resetReceiver,
  savedCopy,
  shareToReceiver,
  sweepPresented,
  writeControl,
} from "./shareReceiverSupport";
import { awaitShareHeld, batchIds, newBatches } from "./sharingHarnessSupport";
import { expectBalancedLifetime, setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * N1 (Android): a share started straight at the in-repo `HarnessShareReceiver`, with no
 * chooser, and the receiver's own record of what arrived. Covers AS-1 (saved bytes match, after
 * the originals are deleted), AS-2 (duplicate names arrive distinct, in request order), AS-5
 * (receiver-side bytes and MIME per source kind), AS-12 (delayed read after settlement), SH11
 * (a descriptor held by the recipient pins the batch through a sweep), and a share refused
 * before its hold and back-to-back shares.
 *
 * The receiver shares the app uid, so this proves the library's provider, staging and hand-off
 * path, not a foreign URI grant (ambiguity 6; SH12 stays deferred). Run with
 * `harness:android`. Source ASCII only, no raw NUL.
 */
const HOLD_TIMEOUT = 30_000;

const BACK_TO_BACK_ROUNDS = 40;

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const AUTHORITY = "content://com.nitrofilemanagerexample.harness/";

const DAY_MS = 24 * 60 * 60 * 1000;

async function code(result: Promise<unknown>): Promise<string> {
  try {
    await result;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }

  throw new Error("Expected a rejection");
}

describe("N1: share to the in-repo receiver", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so these hooks run before it is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(async () => {
    SharingTestHooks.reset();
    await sweepPresented();
  });

  const root = setupCacheRoot("harness-share-receiver");
  const backing = FileSystem.directory(`${FileSystem.cacheDirectory}harness-content/`);

  async function source(name: string, text: string, directory = root): Promise<File> {
    const file = directory.createFile(name);

    await file.writeText(text);

    return file;
  }

  beforeAll(() => {
    if (!backing.exists) {
      backing.create();
    }
  });

  afterEach(async () => {
    SharingTestHooks.releaseHold();
    await writeControl({ release: true });
    await sweepPresented();
    SharingTestHooks.reset();
  });

  afterAll(async () => {
    await resetReceiver();
  });

  it("hands a text and subject share straight to the receiver and settles handedOff", async () => {
    await resetReceiver();
    await writeControl({});
    const file = await source("as-n1-text.txt", "N1 text share\n");
    const result = await shareToReceiver(file, { text: "N1 body \u00e9", subject: "N1 subject" });
    expect(result.outcome).toBe("handed-off");
    expect(result.activity).toBe(RECEIVER);
    expect(SharingTestHooks.shareTargetScripted).toBe(false);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
    const received = await awaitReceived("done");
    expect(received.error).toBeUndefined();
    expect(received.action).toBe("android.intent.action.SEND");
    expect(received.text).toBe("N1 body \u00e9");
    expect(received.subject).toBe("N1 subject");
    expect(received.clipItems).toBe(1);
    expect(received.streams).toHaveLength(1);
    expect(received.streams[0].sha256).toBe(await file.hash("sha256"));
  });

  it("ADR-0001: an abort after native handoff preserves the share result", async () => {
    await resetReceiver();
    await writeControl({});
    const file = await source("late-abort.txt", "late abort source\n");
    const controller = new AbortController();
    SharingTestHooks.holdNextShare("after-presentation", HOLD_TIMEOUT);
    const pending = shareToReceiver(file, { signal: controller.signal });

    try {
      const held = await awaitShareHeld(pending, 10_000);
      // The scripted receiver has been launched and handed-off recorded before this hold.
      expect(held.stage).toBe("after-presentation");
      expect(SharingTestHooks.liveOperations).toBe(1);
      controller.abort();
    } finally {
      SharingTestHooks.releaseHold();
    }

    expect(await pending).toEqual({ outcome: "handed-off", activity: RECEIVER });
  });

  it("AS-1: the receiver saves the original bytes even after the originals are deleted", async () => {
    await resetReceiver();
    await writeControl({});
    const first = await source("as1-first.txt", "AS-1 first original\n");
    const second = await source("as1-second.txt", "AS-1 second original, a little longer\n");
    const hashes = [await first.hash("sha256"), await second.hash("sha256")];
    // Park after staging, delete the originals, then let the share reach the receiver.
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const pending = shareToReceiver([first, second]);

    try {
      await awaitShareHeld(pending, 10_000);
      await first.remove();
      await second.remove();
      expect(first.exists).toBe(false);
      expect(second.exists).toBe(false);
    } finally {
      SharingTestHooks.releaseHold();
    }

    expect((await pending).outcome).toBe("handed-off");
    const received = await awaitReceived("done");
    expect(received.error).toBeUndefined();
    expect(received.action).toBe("android.intent.action.SEND_MULTIPLE");
    expect(received.streams.map((stream) => stream.sha256)).toEqual(hashes);
    expect(received.streams.map((stream) => stream.error)).toEqual([undefined, undefined]);
    expect(await savedCopy(received, 0).hash("sha256")).toBe(hashes[0]);
    expect(await savedCopy(received, 1).hash("sha256")).toBe(hashes[1]);
    expect(await savedCopy(received, 0).text()).toBe("AS-1 first original\n");
  });

  it("#50: a share refused before its hold fails with its own error, not a hold timeout", async () => {
    const file = await source("refused-before-hold.txt", "refused before the hold\n");
    await PickerTestHooks.reservePresentation();

    try {
      SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
      const failure = await rejection(awaitShareHeld(shareToReceiver(file), 10_000));
      expect(failure.code).toBe("busy");
      expect(failure.message).toContain("already in progress");
    } finally {
      await PickerTestHooks.releasePresentation();
    }
  });

  it("ADR-0012: a newly presented share expires 24 hours after its presentation", async () => {
    await resetReceiver();
    await writeControl({});
    const file = await source("expiry.txt", "expiry source\n");
    const before = await batchIds();
    const started = Date.now();
    expect((await shareToReceiver(file)).outcome).toBe("handed-off");
    const settled = Date.now();
    const id = (await newBatches(before))[0] ?? "";
    expect(id.length).toBeGreaterThan(0);

    const presented = async () =>
      (await SharingTestHooks.listBatches()).find(
        (record) => record.id === id && record.state === "presented",
      );

    await waitUntil(async () => (await presented()) !== undefined, 5000);
    const expiresAt = (await presented())?.expiresAt ?? 0;
    expect(expiresAt).toBeGreaterThanOrEqual(started + DAY_MS - 1000);
    expect(expiresAt).toBeLessThanOrEqual(settled + DAY_MS + 1000);
    expect((await awaitReceived("done")).error).toBeUndefined();
  });

  it("ADR-0039: the receiver reads the bytes of a file shared from noBackupDirectory", async () => {
    await resetReceiver();
    await writeControl({});

    const directory = FileSystem.directory(
      `${FileSystem.noBackupDirectory}harness-share-no-backup/`,
    );

    await directory.remove({ idempotent: true });
    directory.create();

    try {
      const text = "shared from the no-backup folder\n";
      const file = await source("no-backup.txt", text, directory);
      const hash = await file.hash("sha256");
      expect((await shareToReceiver(file)).outcome).toBe("handed-off");
      const received = await awaitReceived("done");
      expect(received.error).toBeUndefined();
      expect(received.streams.map((stream) => stream.sha256)).toEqual([hash]);
      expect(await savedCopy(received, 0).text()).toBe(text);
    } finally {
      await directory.remove({ idempotent: true });
    }
  });

  it("AS-2: a repeated file arrives three times, distinct and in request order, with its own bytes", async () => {
    await resetReceiver();
    await writeControl({});
    const first = await source("same-name.txt", "AS-2 first\n");
    const otherDirectory = FileSystem.directory(`${root.uri}other/`);
    otherDirectory.create();
    const second = await source("same-name.txt", "AS-2 second, different bytes\n", otherDirectory);
    const hashes = [await first.hash("sha256"), await second.hash("sha256")];
    expect(hashes[0]).not.toBe(hashes[1]);

    await shareToReceiver([first, second, first]);
    const received = await awaitReceived("done");
    expect(received.error).toBeUndefined();
    expect(received.streams).toHaveLength(3);
    // Order is the EXTRA_STREAM list order, and each copy carries its own bytes.
    expect(received.streams.map((stream) => stream.sha256)).toEqual([
      hashes[0],
      hashes[1],
      hashes[0],
    ]);
    expect(new Set(received.streams.map((stream) => stream.uri)).size).toBe(3);
    // The name is kept and usable; distinctness lives in the per-item URI directory.
    expect(received.streams.map((stream) => stream.name)).toEqual([
      "same-name.txt",
      "same-name.txt",
      "same-name.txt",
    ]);
    expect(received.streams.map((stream) => stream.error)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(await savedCopy(received, 1).text()).toBe("AS-2 second, different bytes\n");
    await otherDirectory.remove({ idempotent: true });
  });

  it("AS-5: the receiver reads correct bytes and MIME for every source kind", async () => {
    await resetReceiver();
    await writeControl({});
    const filePlain = await source("as5-file.txt", "AS-5 file source\n");
    const extensionless = await source("as5-noext", "AS-5 extensionless source\n");
    const empty = await source("as5-empty.txt", "");
    await source("as5-content.txt", "AS-5 content provider source\n", backing);
    await source("pipe-as5-stream.txt", "AS-5 pipe source, unknown size\n", backing);
    const content = FileSystem.file(`${AUTHORITY}as5-content.txt`);
    const pipe = FileSystem.file(`${AUTHORITY}pipe-as5-stream.txt`);
    const sources = [filePlain, extensionless, content, pipe, empty];

    const expected = [
      { name: "as5-file.txt", mime: "text/plain", sha: await filePlain.hash("sha256") },
      {
        name: "as5-noext",
        mime: "application/octet-stream",
        sha: await extensionless.hash("sha256"),
      },
      {
        name: "as5-content.txt",
        mime: "text/plain",
        sha: await FileSystem.file(`${backing.uri}as5-content.txt`).hash("sha256"),
      },
      {
        name: "pipe-as5-stream.txt",
        mime: "text/plain",
        sha: await FileSystem.file(`${backing.uri}pipe-as5-stream.txt`).hash("sha256"),
      },
      { name: "as5-empty.txt", mime: "text/plain", sha: EMPTY_SHA256 },
    ];

    try {
      await shareToReceiver(sources);
      const received = await awaitReceived("done");
      const presentation = SharingTestHooks.lastSharePresentation;
      expect(received.error).toBeUndefined();
      expect(received.streams.map((stream) => stream.error)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      expect(received.streams.map((stream) => stream.name)).toEqual(
        expected.map((item) => item.name),
      );
      expect(received.streams.map((stream) => stream.mime)).toEqual(
        expected.map((item) => item.mime),
      );
      expect(received.streams.map((stream) => stream.sha256)).toEqual(
        expected.map((item) => item.sha),
      );
      expect(received.streams[4].size).toBe(0);
      // The N6 record agrees with what the recipient saw.
      expect(presentation?.items.map((item) => item.mimeType)).toEqual(
        received.streams.map((stream) => stream.mime),
      );
      expect(presentation?.items.map((item) => item.name)).toEqual(
        received.streams.map((stream) => stream.name),
      );
    } finally {
      await FileSystem.file(`${backing.uri}as5-content.txt`).remove({ idempotent: true });
      await FileSystem.file(`${backing.uri}pipe-as5-stream.txt`).remove({ idempotent: true });
    }
  });

  it("AS-12: settles at handoff, then a delayed read and re-read still get the bytes, and the gate frees", async () => {
    await resetReceiver();
    await writeControl({ readDelayMs: 5000, rereadAfterMs: 1000 });
    const file = await source("as12-delayed.txt", "AS-12 delayed read\n");
    const sha = await file.hash("sha256");
    const result = await shareToReceiver(file);
    expect(result.outcome).toBe("handed-off");
    expect(result.activity).toBe(RECEIVER);
    // Settled while the recipient has not read anything yet.
    const early = await awaitReceived("arrived");
    expect(early.phase).toBe("arrived");
    expect(early.streams[0].sha256).toBeUndefined();
    // The share's batch is retained for the delayed read.
    const batches = await SharingTestHooks.listBatches();
    expect(batches.filter((batch) => batch.state === "presented")).toHaveLength(1);

    const received = await awaitReceived("done", 30_000);
    expect(received.error).toBeUndefined();
    expect(received.streams[0].error).toBeUndefined();
    expect(received.streams[0].sha256).toBe(sha);
    expect(received.streams[0].reread?.sha256).toBe(sha);
    expect(received.streams[0].reread?.error).toBeUndefined();
    await expectBalancedLifetime(10_000);
  });

  it("SH11: a descriptor held by the recipient pins the batch through a sweep until it is closed", async () => {
    await resetReceiver();
    await writeControl({ holdMs: 60_000 });
    const file = await source("sh11-held.txt", "SH11 held descriptor\n");
    expect((await shareToReceiver(file)).outcome).toBe("handed-off");
    const received = await awaitReceived("done");
    expect(received.error).toBeUndefined();
    expect(received.holding).toBe(true);
    // The receiver Activity is gone and the session has closed its own lease, so only the
    // provider's pin on the held descriptor can protect the batch now.
    await expectBalancedLifetime(10_000);

    const [held] = (await SharingTestHooks.listBatches()).filter(
      (batch) => batch.state === "presented",
    );

    expect(held).toBeDefined();
    expect(held.pinned).toBe(true);

    await sweepPresented();
    const survivors = await SharingTestHooks.listBatches();
    expect(survivors.map((batch) => batch.id)).toContain(held.id);
    expect(await savedCopy(received, 0).text()).toBe("SH11 held descriptor\n");

    await writeControl({ holdMs: 60_000, release: true });
    await waitUntil(async () => {
      const batch = (await SharingTestHooks.listBatches()).find((entry) => entry.id === held.id);

      return batch !== undefined && !batch.pinned;
    }, 15_000);
    await sweepPresented();
    expect((await SharingTestHooks.listBatches()).map((batch) => batch.id)).not.toContain(held.id);
  });

  it("rejects a scripted target that is not installed and leaves the gate free", async () => {
    await resetReceiver();
    const file = await source("as-n1-missing.txt", "no such component\n");
    SharingTestHooks.scriptNextShareTarget("com.nitrofilemanagerexample/.NoSuchReceiver");
    const failure = await code(Sharing.share(file));
    expect(failure.length).toBeGreaterThan(0);
    expect(SharingTestHooks.shareTargetScripted).toBe(false);
    expect((await readReceived())?.phase).toBeUndefined();
  });

  // Last, so no test starts its share while the final round's host may still be regaining focus.
  it("#50: back-to-back shares reach the receiver while the host regains focus", async () => {
    const file = await source("back-to-back.txt", "back-to-back share\n");
    const sha = await file.hash("sha256");
    await resetReceiver();
    await writeControl({});

    // Each round shares again the moment the gate frees, as AS-1 does after the text share.
    for (let round = 0; round < BACK_TO_BACK_ROUNDS; round += 1) {
      let result: ShareResult;

      try {
        result = await shareToReceiver(file);
      } catch (error) {
        throw new Error(`round ${round}: ${String(error)}`, { cause: error });
      }

      expect(result.outcome).toBe("handed-off");
      expect((await awaitReceived("done")).streams[0]?.sha256).toBe(sha);
      await resetReceiver();
      await writeControl({});
      await awaitGateFree();
    }
  });
});
