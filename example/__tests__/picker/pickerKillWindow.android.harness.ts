import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { code, rejection, setupCacheRoot } from "../harnessSupport";
import { AUTHORITY, BACKING, discard, names, sourceUri } from "./pickerHarnessSupport";
import { HOLD_TIMEOUT, awaitHeldAt, gateFree, stagingEmpty, tracked } from "./pickerHoldSupport";
import type { Settlement } from "./pickerHoldSupport";

/**
 * The Android seams that let a QA flow kill the process inside a
 * window and prove what survived. Everything here runs without a kill:
 *
 * - `nativeProcess` names this native process. A driver saves its `id` before a
 *   kill and compares it after relaunch, which a JS reload cannot fake.
 * - C6: a pick parked at a pick hold leaves a durable record (stage,
 *   request id, process) before the hold reads `held`, so it survives the kill.
 * - S8: `holdNextGrantRelease` parks the release pass of one persisted
 *   grant after `forget` has committed the invalidation and before anything is
 *   released. `readCommittedRegistrations` and `readPendingGrantReleases` read
 *   the committed generation from disk while the registry's owner is parked, and
 *   the parked pass leaves a durable record too.
 *
 * The holder drop is the internal `dispose()`, reached with
 * `nativeEntryOf`. Counters are read after `await listRegistrations()`, the
 * release-ordering barrier. The S8 fixture lives in two sub-trees of the
 * example's `HarnessDocumentsProvider` that only this suite uses. Sources stay
 * ASCII only.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const FOLDER = "kill-window";

const OTHER_FOLDER = "kill-window-other";

const CONTENT = "granted\n";

/** A well-formed token no registration has: forgetting it only runs a recovery pass. */
const MISSING_TOKEN = "nfm-picker:2:android:00000000-0000-4000-8000-000000000000";

function treeUri(folder: string): string {
  return `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${folder}`)}`;
}

function documentUri(folder: string, name: string): string {
  return `${treeUri(folder)}/document/${encodeURIComponent(`root/${folder}/${name}`)}`;
}

const TREE = treeUri(FOLDER);

const OTHER_TREE = treeUri(OTHER_FOLDER);

const FULFILLED = { outcome: "fulfilled", value: undefined };

const staging = () => FileSystem.directory(PickerTestHooks.importStagingDirectory);

const published = () => FileSystem.directory(PickerTestHooks.importPublishedDirectory);

/** Counters after the release-ordering barrier. */
async function released(): Promise<number> {
  await PickerTestHooks.listRegistrations();

  return PickerTestHooks.grantsReleased;
}

describe("Picker kill-window seams (Android)", () => {
  // Registered before the backing, so the revokes and the reset run before it is removed.
  afterAll(() => {
    PickerTestHooks.revokeGrant(TREE);
    PickerTestHooks.revokeGrant(OTHER_TREE);
    PickerTestHooks.reset();
  });

  const backing = setupCacheRoot("harness-saf");

  beforeAll(async () => {
    await backing.createFile("first.txt").writeText("first source\n");
    await backing.createFile("second.txt").writeText("second source, longer bytes\n");

    for (const folder of [FOLDER, OTHER_FOLDER]) {
      const directory = FileSystem.directory(`${BACKING}${folder}/`);
      directory.create();
      await directory
        .createFile(folder === FOLDER ? "granted.txt" : "other.txt")
        .writeText(CONTENT);
    }
  });

  describe("Native process witness", () => {
    it("names this process with a UUID and a positive pid, stable across reads and reset", () => {
      const first = PickerTestHooks.nativeProcess;
      expect(first.id).toMatch(UUID);
      expect(Number.isInteger(first.pid)).toBe(true);
      expect(first.pid).toBeGreaterThan(0);
      expect(PickerTestHooks.nativeProcess).toEqual(first);
      PickerTestHooks.reset();
      expect(PickerTestHooks.nativeProcess).toEqual(first);
    });
  });

  describe("C6 pick hold record", () => {
    const imported: Array<File> = [];

    function keep(result: Awaited<Settlement<File | undefined>["settled"]>): File {
      if (result.outcome !== "fulfilled" || result.value === undefined) {
        throw new Error(`expected an imported file, got ${JSON.stringify(result)}`);
      }

      imported.push(result.value);

      return result.value;
    }

    beforeEach(() => {
      PickerTestHooks.reset();
    });

    afterEach(async () => {
      PickerTestHooks.reset();
      await gateFree();

      for (const file of imported.splice(0)) {
        await discard(file);
      }

      await stagingEmpty(staging());
    });

    it("starts empty, and an import with no hold armed writes no record", async () => {
      expect(await PickerTestHooks.readPickHoldRecord()).toBeUndefined();
      PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
      keep(await tracked(Picker.pickFile()).settled);
      expect(await PickerTestHooks.readPickHoldRecord()).toBeUndefined();
    });

    it("beforeCommit: the record names the parked request and this process while it is held", async () => {
      const publishedBefore = await names(published());
      PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
      PickerTestHooks.holdNextPick("beforeCommit", HOLD_TIMEOUT);
      const pick = tracked(Picker.pickFile());
      let requestId = "";

      try {
        await awaitHeldAt("beforeCommit");
        const stagedRequests = await names(staging());
        expect(stagedRequests.length).toBe(1);
        requestId = stagedRequests[0] ?? "";
        expect(requestId).toMatch(UUID);
        expect(await PickerTestHooks.readPickHoldRecord()).toEqual({
          stage: "beforeCommit",
          requestId,
          process: PickerTestHooks.nativeProcess,
        });

        // The C6 boundary: complete bytes staged, nothing new published, request unsettled.
        const staged = FileSystem.file(
          `${PickerTestHooks.importStagingDirectory}${requestId}/0/first.txt`,
        );

        expect(await staged.text()).toBe("first source\n");
        expect(await names(published())).toEqual(publishedBefore);
        expect(pick.settlements).toBe(0);
      } finally {
        PickerTestHooks.releasePickHold();
      }

      const file = keep(await pick.settled);
      expect(pick.settlements).toBe(1);
      expect(await file.text()).toBe("first source\n");
      expect(file.uri.startsWith(`${PickerTestHooks.importPublishedDirectory}${requestId}/`)).toBe(
        true,
      );
      // The record is durable, not a live status: it outlives the release until reset.
      expect((await PickerTestHooks.readPickHoldRecord())?.requestId).toBe(requestId);
      PickerTestHooks.reset();
      expect(await PickerTestHooks.readPickHoldRecord()).toBeUndefined();
    });

    it("beforeCopy and afterCommit records carry their request id; a newer hold replaces the record", async () => {
      const seen: Array<string> = [];

      for (const stage of ["beforeCopy", "afterCommit"] as const) {
        PickerTestHooks.scriptNextSelection([sourceUri("second.txt")], false);
        PickerTestHooks.holdNextPick(stage, HOLD_TIMEOUT);
        const pick = tracked(Picker.pickFile());

        try {
          await awaitHeldAt(stage);
          const record = await PickerTestHooks.readPickHoldRecord();
          expect(record?.stage).toBe(stage);
          expect(record?.process).toEqual(PickerTestHooks.nativeProcess);
          const requestId = record?.requestId ?? "";
          expect(requestId).toMatch(UUID);
          // Before the copy the request owns staging; after the commit it is published.
          const where = stage === "beforeCopy" ? staging() : published();
          expect(await names(where)).toContain(requestId);
          seen.push(requestId);
        } finally {
          PickerTestHooks.releasePickHold();
        }

        const file = keep(await pick.settled);
        const requestId = seen.at(-1);
        expect(
          file.uri.startsWith(`${PickerTestHooks.importPublishedDirectory}${requestId}/`),
        ).toBe(true);
      }

      expect(seen[0]).not.toBe(seen[1]);
      expect((await PickerTestHooks.readPickHoldRecord())?.stage).toBe("afterCommit");
    });

    it("beforeCleanup: a failed import parks with its request id before reporting the error", async () => {
      PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
      PickerTestHooks.failImportWrite(1);
      PickerTestHooks.holdNextPick("beforeCleanup", HOLD_TIMEOUT);
      const pick = tracked(Picker.pickFile());

      try {
        await awaitHeldAt("beforeCleanup");
        const record = await PickerTestHooks.readPickHoldRecord();
        expect(record?.stage).toBe("beforeCleanup");
        expect(await names(staging())).toEqual([record?.requestId]);
        // The failure is decided, but reported only after cleanup (ADR 0021).
        expect(pick.settlements).toBe(0);
      } finally {
        PickerTestHooks.releasePickHold();
      }

      const result = await pick.settled;

      if (result.outcome !== "rejected") {
        throw new Error("expected the import to fail");
      }

      expect(result.error.code).toBe("ioError");
      expect(await names(staging())).toEqual([]);
      expect(pick.settlements).toBe(1);
    });

    it("dismissal: the record has no request id, because no import exists yet", async () => {
      PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
      PickerTestHooks.holdNextPick("dismissal", HOLD_TIMEOUT);
      const pick = tracked(Picker.pickFile());

      try {
        await awaitHeldAt("dismissal");
        const record = await PickerTestHooks.readPickHoldRecord();
        expect(record?.stage).toBe("dismissal");
        expect(record?.requestId).toBeUndefined();
        expect(record?.process).toEqual(PickerTestHooks.nativeProcess);
      } finally {
        PickerTestHooks.releasePickHold();
      }

      keep(await pick.settled);
    });

    it("a held pick that times out fails, and its record stays", async () => {
      PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
      PickerTestHooks.holdNextPick("beforeCommit", 400);
      const result = await tracked(Picker.pickFile()).settled;

      if (result.outcome !== "rejected") {
        throw new Error("expected the held pick to time out");
      }

      expect(result.error.code).toBe("ioError");
      expect(PickerTestHooks.pickHoldStatus.state).toBe("timed-out");
      const record = await PickerTestHooks.readPickHoldRecord();
      expect(record?.stage).toBe("beforeCommit");
      expect(record?.process).toEqual(PickerTestHooks.nativeProcess);
      // The failed request cleans its own staging; nothing of it is published.
      await stagingEmpty(staging());
      expect(await names(published())).not.toContain(record?.requestId);
    });
  });

  describe("S8 grant release hold", () => {
    const holders = new Set<File>();
    const tokens = new Set<string>();

    async function pick(folder: string, name: string): Promise<File> {
      PickerTestHooks.scriptNextSelection([documentUri(folder, name)], true);
      const picked = await Picker.pickFile({ mode: "open" });

      if (picked === undefined) {
        throw new Error("expected a picked file");
      }

      holders.add(picked);

      return picked;
    }

    async function persist(file: File): Promise<string> {
      const token = await Picker.persist(file);
      tokens.add(token);

      return token;
    }

    function forget(token: string): Promise<void> {
      tokens.delete(token);

      return Picker.forget(token);
    }

    /** The test-only holder drop. */
    function dispose(file: File): void {
      holders.delete(file);
      nativeEntryOf(file).dispose();
    }

    beforeEach(async () => {
      PickerTestHooks.revokeGrant(TREE);
      PickerTestHooks.revokeGrant(OTHER_TREE);
      PickerTestHooks.reset();
      // Settle a recovery pass that a runtime start or an earlier test scheduled.
      await PickerTestHooks.listRegistrations();
    });

    afterEach(async () => {
      // Reset first: it lets a parked release go before cleanup needs the registry.
      PickerTestHooks.reset();

      for (const file of holders) {
        dispose(file);
      }

      for (const token of Array.from(tokens)) {
        await forget(token);
      }

      await PickerTestHooks.listRegistrations();
      PickerTestHooks.revokeGrant(TREE);
      PickerTestHooks.revokeGrant(OTHER_TREE);
    });

    it("waiting for an armed hold that is never reached fails rather than passes", async () => {
      PickerTestHooks.holdNextGrantRelease(documentUri(FOLDER, "granted.txt"), HOLD_TIMEOUT);
      expect(await code(PickerTestHooks.awaitGrantReleaseHold(100))).toBe("ioError");
      PickerTestHooks.releaseGrantReleaseHold();
      expect(PickerTestHooks.grantReleaseHoldState).toBe("idle");
    });

    it("readCommittedRegistrations and readPendingGrantReleases read from disk", async () => {
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);
      const file = await pick(FOLDER, "granted.txt");
      const token = await persist(file);
      expect(PickerTestHooks.grantsAcquired).toBe(1);

      const registrations = await PickerTestHooks.readCommittedRegistrations();
      expect(registrations).toContain(token);
      expect(registrations).toEqual(await PickerTestHooks.listRegistrations());
      // A grant a registration still references is not a release obligation.
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);

      await forget(token);
      expect(await PickerTestHooks.readCommittedRegistrations()).not.toContain(token);
      // The live holder defers the release, so the record stays as an obligation.
      expect(await PickerTestHooks.readPendingGrantReleases()).toContain(TREE);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(true);
      expect(await released()).toBe(0);

      dispose(file);
      expect(await released()).toBe(1);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);
    });

    it("S8: forget parks between invalidation and grant release; the release follows the hold", async () => {
      const file = await pick(FOLDER, "granted.txt");
      const token = await persist(file);
      expect(PickerTestHooks.grantsAcquired).toBe(1);
      PickerTestHooks.holdNextGrantRelease(file.uri, HOLD_TIMEOUT);
      const forgetting = tracked(forget(token));
      let key = "";

      try {
        key = await PickerTestHooks.awaitGrantReleaseHold(10_000);
        // The hold reports the grant record: the tree root of the picked document.
        expect(key).toBe(TREE);
        expect(PickerTestHooks.grantReleaseHoldState).toBe("held");
        // Invalidated on disk, and the grant record kept as the release obligation.
        expect(await PickerTestHooks.readCommittedRegistrations()).not.toContain(token);
        expect(await PickerTestHooks.readPendingGrantReleases()).toContain(key);
        // Nothing is released yet, and forget has not settled.
        expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(true);
        expect(PickerTestHooks.grantsReleased).toBe(0);
        expect(forgetting.settlements).toBe(0);
        // The record a kill leaves behind names this grant and this process.
        expect(await PickerTestHooks.readGrantReleaseHoldRecord()).toEqual({
          grantUri: key,
          process: PickerTestHooks.nativeProcess,
        });
        // Drop the last holder while parked, as a kill would: nothing then defers the release.
        dispose(file);
        expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(true);
      } finally {
        PickerTestHooks.releaseGrantReleaseHold();
      }

      expect(await forgetting.settled).toEqual(FULFILLED);
      expect(forgetting.settlements).toBe(1);
      expect(await released()).toBe(1);
      expect(PickerTestHooks.grantReleaseHoldState).toBe("released");
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(key);
      expect((await rejection(Picker.restore(token))).code).toBe("notFound");
      // The record is durable: it outlives the release until reset.
      expect((await PickerTestHooks.readGrantReleaseHoldRecord())?.grantUri).toBe(key);
    });

    it("S8: with a live holder the parked pass defers the release, and the obligation stays", async () => {
      const file = await pick(FOLDER, "granted.txt");
      const token = await persist(file);
      PickerTestHooks.holdNextGrantRelease(TREE, HOLD_TIMEOUT);
      const forgetting = tracked(forget(token));

      try {
        expect(await PickerTestHooks.awaitGrantReleaseHold(10_000)).toBe(TREE);
      } finally {
        PickerTestHooks.releaseGrantReleaseHold();
      }

      expect(await forgetting.settled).toEqual(FULFILLED);
      expect(await released()).toBe(0);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(true);
      expect(await PickerTestHooks.readPendingGrantReleases()).toContain(TREE);
      expect(await file.text()).toBe(CONTENT);

      dispose(file);
      expect(await released()).toBe(1);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);
    });

    it("a grant still referenced by another registration, or another grant, passes the hold", async () => {
      const file = await pick(FOLDER, "granted.txt");
      const first = await persist(file);
      const second = await persist(file);
      const other = await pick(OTHER_FOLDER, "other.txt");
      const otherToken = await persist(other);
      expect(PickerTestHooks.grantsAcquired).toBe(2);
      PickerTestHooks.holdNextGrantRelease(TREE, HOLD_TIMEOUT);

      // `second` still references the grant, so the pass returns before the hold point.
      await forget(first);
      expect(PickerTestHooks.grantReleaseHoldState).toBe("armed");
      // A release of another grant runs to completion while this hold is armed.
      dispose(other);
      await forget(otherToken);
      expect(await released()).toBe(1);
      expect(PickerTestHooks.hasPersistedGrant(OTHER_TREE)).toBe(false);
      expect(PickerTestHooks.grantReleaseHoldState).toBe("armed");

      // The last registration of the armed grant parks.
      dispose(file);
      const forgetting = tracked(forget(second));

      try {
        expect(await PickerTestHooks.awaitGrantReleaseHold(10_000)).toBe(TREE);
        expect(forgetting.settlements).toBe(0);
      } finally {
        PickerTestHooks.releaseGrantReleaseHold();
      }

      expect(await forgetting.settled).toEqual(FULFILLED);
      expect(await released()).toBe(2);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
    });

    it("a parked release that times out keeps the obligation, and forget still resolves", async () => {
      // The holder stays alive through the timeout, so no other recovery pass queued behind the
      // parked one can release the grant before the assertions; the timed-out pass itself fails
      // at the hold, before its holder check.
      const file = await pick(FOLDER, "granted.txt");
      const token = await persist(file);
      PickerTestHooks.holdNextGrantRelease(TREE, 400);

      // Release is best effort after the commit, so forget still resolves.
      expect(await tracked(forget(token)).settled).toEqual(FULFILLED);
      expect(PickerTestHooks.grantReleaseHoldState).toBe("timed-out");
      expect(await released()).toBe(0);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(true);
      expect(await PickerTestHooks.readCommittedRegistrations()).not.toContain(token);
      expect(await PickerTestHooks.readPendingGrantReleases()).toContain(TREE);
      expect((await PickerTestHooks.readGrantReleaseHoldRecord())?.grantUri).toBe(TREE);

      // The next recovery pass performs the release it still owes.
      dispose(file);
      await Picker.forget(MISSING_TOKEN);
      expect(await released()).toBe(1);
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);
    });

    it("reset lets a parked release continue and clears its record", async () => {
      const file = await pick(FOLDER, "granted.txt");
      const token = await persist(file);
      dispose(file);
      await PickerTestHooks.listRegistrations();
      PickerTestHooks.holdNextGrantRelease(TREE, HOLD_TIMEOUT);
      const forgetting = tracked(forget(token));
      expect(await PickerTestHooks.awaitGrantReleaseHold(10_000)).toBe(TREE);

      PickerTestHooks.reset();
      expect(await forgetting.settled).toEqual(FULFILLED);
      expect(PickerTestHooks.grantReleaseHoldState).toBe("idle");
      expect(await PickerTestHooks.readGrantReleaseHoldRecord()).toBeUndefined();
      await PickerTestHooks.listRegistrations();
      // reset zeroes the counters while the release is in flight, so only the OS state is read.
      expect(PickerTestHooks.hasPersistedGrant(TREE)).toBe(false);
      expect(await PickerTestHooks.readPendingGrantReleases()).not.toContain(TREE);
    });
  });
});
