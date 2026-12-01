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
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { code } from "../harnessSupport";
import { BACKING, discard, names, sourceUri, expectNothingPublished } from "./pickerHarnessSupport";
import {
  HOLD_TIMEOUT,
  ABANDONED_ID,
  awaitHeldAt,
  gateFree,
  seedAbandonedStaging,
  stagingEmpty,
  tracked,
} from "./pickerHoldSupport";

async function expectOriginalsIntact(): Promise<void> {
  expect(await FileSystem.createFile(`${BACKING}first.txt`).text()).toBe("first source\n");
  expect(await FileSystem.createFile(`${BACKING}second.txt`).text()).toBe(
    "second source, longer bytes\n",
  );
}

/**
 * Gated cancellation and cleanup: C2 (abort with the chooser dismissal held), C3 and
 * AP-9 (abort during an import), C4 (abort around commit), C7 (a second request never
 * sweeps a held request's staging) and C8 (an import failure whose cleanup is held).
 * The chooser is bypassed with a scripted selection. `holdNextPick` parks the next pick
 * at a stage, `awaitPickHold` proves it got there, and `releasePickHold` (or `reset`,
 * which the afterEach runs) lets it go. A hold that is never released fails its pick
 * with `ioError` after its timeout, so a timeout is a failure, never evidence.
 * Sources stay ASCII only.
 */
describe("Picker holds", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;
  const imported: Array<File> = [];

  beforeAll(() => {
    backing = FileSystem.createDirectory(BACKING);
    staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);
    published = FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory);
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("first.txt").writeText("first source\n");
    await backing.createFile("second.txt").writeText("second source, longer bytes\n");
  });

  afterEach(async () => {
    PickerTestHooks.reset();
    await gateFree();

    for (const file of imported.splice(0)) {
      await discard(file);
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("waiting for an armed hold that is never reached fails rather than passes", async () => {
    PickerTestHooks.holdNextPick("beforeCommit", HOLD_TIMEOUT);
    expect(await code(PickerTestHooks.awaitPickHold(100))).toBe("ioError");
    PickerTestHooks.releasePickHold();
    expect(PickerTestHooks.pickHoldStatus.state).toBe("idle");
  });

  it("an unreleased dismissal hold times out into an ioError and frees the gate", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    PickerTestHooks.holdNextPick("dismissal", 400);
    const pick = tracked(Picker.pickFile());
    const result = await pick.settled;

    expect(result.outcome).toBe("rejected");

    if (result.outcome === "rejected") {
      expect(result.error.code).toBe("ioError");
    }

    expect(PickerTestHooks.pickHoldStatus.state).toBe("timed-out");
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    await gateFree();
    expect(pick.settlements).toBe(1);
  });

  it("C2: abort with the dismissal held rejects promptly, keeps the gate, discards the late result", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    PickerTestHooks.holdNextPick("dismissal", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFile({ signal: controller.signal }));

    await awaitHeldAt("dismissal");
    // The held scripted pick stands in for a chooser that is still on screen.
    expect(await PickerTestHooks.hasPresentation()).toBe(true);
    expect(PickerTestHooks.presentationsStarted).toBe(1);

    controller.abort();
    const aborted = await pick.settled;
    expect(aborted.outcome).toBe("rejected");

    if (aborted.outcome === "rejected") {
      expect(aborted.error.code).toBe("cancelled");
    }

    // Settled while the hold is still parked, so the rejection was prompt.
    expect(PickerTestHooks.pickHoldStatus.state).toBe("held");

    // A second request is refused while the first chooser is still up, and shows no UI.
    const second = tracked(Picker.pickFile());
    const refused = await second.settled;
    expect(refused.outcome).toBe("rejected");

    if (refused.outcome === "rejected") {
      expect(refused.error.code).toBe("invalidArgument");
    }

    expect(PickerTestHooks.presentationsStarted).toBe(1);
    expect(await PickerTestHooks.hasPresentation()).toBe(true);

    PickerTestHooks.releasePickHold();
    await gateFree();
    expect(PickerTestHooks.pickHoldStatus.state).toBe("released");
    // The late selection is discarded: nothing copied, nothing published, still one settlement.
    await stagingEmpty(staging);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    await expectNothingPublished(published, publishedBefore);
    expect(pick.settlements).toBe(1);
    await expectOriginalsIntact();

    // A fresh pick works once the chooser is really gone.
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    const fresh = await Picker.pickFile();

    if (fresh === undefined) {
      throw new Error("expected a fresh import");
    }

    imported.push(fresh);
    expect(await fresh.text()).toBe("first source\n");
  });

  it("C3: abort held before the first copy wakes the request, which cleans staging and then rejects", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.holdNextPick("beforeCopy", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFiles({ signal: controller.signal }));

    await awaitHeldAt("beforeCopy");
    // The request owns a staging area while it is parked.
    expect((await names(staging)).length).toBe(1);
    expect(PickerTestHooks.importSinksOpened).toBe(0);

    controller.abort();
    const aborted = await pick.settled;
    expect(aborted.outcome).toBe("rejected");

    if (aborted.outcome === "rejected") {
      expect(aborted.error.code).toBe("cancelled");
    }

    // The abort woke the parked request, which removed what it owned before rejecting (ADR 0021).
    expect(PickerTestHooks.pickHoldStatus.state).toBe("released");
    expect(await names(staging)).toEqual([]);
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    await expectNothingPublished(published, publishedBefore);
    expect(pick.settlements).toBe(1);
    await expectOriginalsIntact();
  });

  it("AP-9 and C4: abort held before commit cleans every output, then rejects cancelled", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.holdNextPick("beforeCommit", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFiles({ signal: controller.signal }));

    await awaitHeldAt("beforeCommit");
    // Both files were copied into staging before the request reached commit.
    expect(PickerTestHooks.importSinksOpened).toBe(2);
    expect((await names(staging)).length).toBe(1);

    controller.abort();
    const aborted = await pick.settled;
    expect(aborted.outcome).toBe("rejected");

    if (aborted.outcome === "rejected") {
      expect(aborted.error.code).toBe("cancelled");
    }

    // Cleanup finished before the cancellation was reported (ADR 0021).
    expect(PickerTestHooks.pickHoldStatus.state).toBe("released");
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, publishedBefore);
    expect(pick.settlements).toBe(1);
    await expectOriginalsIntact();
  });

  it("C4: abort held after commit resolves the success and keeps the import", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    PickerTestHooks.holdNextPick("afterCommit", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFile({ signal: controller.signal }));

    await awaitHeldAt("afterCommit");
    // Published already; the promise waits for the release.
    expect((await names(published)).length).toBeGreaterThan(0);
    controller.abort();
    PickerTestHooks.releasePickHold();

    const result = await pick.settled;
    expect(result.outcome).toBe("fulfilled");

    if (result.outcome !== "fulfilled" || result.value === undefined) {
      throw new Error("expected the committed import to resolve");
    }

    imported.push(result.value);
    expect(result.value.uri.startsWith(published.uri)).toBe(true);
    expect(await result.value.text()).toBe("first source\n");
    expect(pick.settlements).toBe(1);
    await stagingEmpty(staging);
  });

  it("C7: a second import sweeps abandoned staging but never the held request staging", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    PickerTestHooks.holdNextPick("beforeCopy", HOLD_TIMEOUT);
    const first = tracked(Picker.pickFile());

    await awaitHeldAt("beforeCopy");
    const active = await names(staging);
    expect(active.length).toBe(1);
    const abandoned = await seedAbandonedStaging(staging);
    expect((await names(staging)).sort()).toEqual([...active, ABANDONED_ID].sort());

    // Request B runs to the end while A is parked; the single hold belongs to A.
    PickerTestHooks.scriptNextSelection([sourceUri("second.txt")], false);
    const second = await Picker.pickFile();

    if (second === undefined) {
      throw new Error("expected the second import");
    }

    imported.push(second);
    expect(await second.text()).toBe("second source, longer bytes\n");
    expect(abandoned.exists).toBe(false);
    expect(await names(staging)).toEqual(active);
    expect(PickerTestHooks.pickHoldStatus.state).toBe("held");

    PickerTestHooks.releasePickHold();
    const result = await first.settled;
    expect(result.outcome).toBe("fulfilled");

    if (result.outcome !== "fulfilled" || result.value === undefined) {
      throw new Error("expected the held import to finish");
    }

    imported.push(result.value);
    expect(await result.value.text()).toBe("first source\n");
    await stagingEmpty(staging);
  });

  it("C8: an import failure is decided before cleanup and reported after it; abort meanwhile changes nothing", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.failImportWrite(2);
    PickerTestHooks.holdNextPick("beforeCleanup", HOLD_TIMEOUT);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFiles({ signal: controller.signal }));

    await awaitHeldAt("beforeCleanup");
    // Cleanup has not run: the request still owns its staging, so nothing is reported yet.
    expect((await names(staging)).length).toBe(1);
    expect(pick.settlements).toBe(0);

    controller.abort();
    expect(PickerTestHooks.pickHoldStatus.state).toBe("held");

    PickerTestHooks.releasePickHold();
    const failed = await pick.settled;
    // The decided import error is reported, not the later abort.
    expect(failed.outcome).toBe("rejected");

    if (failed.outcome === "rejected") {
      expect(failed.error.code).toBe("ioError");
      expect(failed.error.message.toLowerCase()).toContain("space");
    }

    // Cleanup finished before the error was reported (ADR 0021).
    expect(await names(staging)).toEqual([]);
    await expectNothingPublished(published, publishedBefore);
    expect(pick.settlements).toBe(1);
    await expectOriginalsIntact();
  });
});
