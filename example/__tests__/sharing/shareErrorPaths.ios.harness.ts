import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  waitUntil,
} from "react-native-harness";
import { FileSystem, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { awaitShareHeld, batchIds, newBatches, settle } from "./sharingHarnessSupport";
import { expectBalancedLifetime, setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * iOS error paths no real target produces on the simulator, driven by one-shot seams that
 * show no system UI:
 *
 * - AS-20: `failNextOpenInPresentation()` makes the next open-in menu behave as if
 *   `presentOpenInMenu` returned false. The open rejects `noHandler` and holds nothing.
 * - AS-3: `failNextActivityCompletion()` takes the accepted share path with no sheet, then
 *   delivers the activity completion `completed: false` with an error (Print), followed by
 *   the disappearance. The share rejects once with the mapped error.
 *
 * A follow-up request with the seam unarmed would present a real menu or sheet, which a
 * Harness case cannot dismiss, so each follow-up stops at a seam-controlled presentation.
 * The real-UI follow-ups are covered by the AS-3 and AS-18/AS-19 iOS flows.
 * Source stays ASCII only.
 */
const DAY = 24 * 60 * 60 * 1000;

const SOURCE_TEXT = "error path source\n";

describe("iOS error-path seams", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
    SharingTestHooks.clearOpenInCallbacks();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-error-paths");
  let file: File;

  beforeAll(async () => {
    file = root.createFile("original.txt");
    await file.writeText(SOURCE_TEXT);
  });

  afterEach(() => {
    SharingTestHooks.reset();
    SharingTestHooks.clearOpenInCallbacks();
  });

  it("reports both arms and clears them on reset", () => {
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(false);

    SharingTestHooks.failNextOpenInPresentation();
    SharingTestHooks.failNextActivityCompletion();
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(true);
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(true);

    SharingTestHooks.reset();
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(false);
  });

  it("AS-20: a refused open-in menu rejects noHandler once and holds no session, lease or reservation", async () => {
    SharingTestHooks.failNextOpenInPresentation();

    const result = await settle(Sharing.openWith(file));

    expect(result.outcome).toBe("noHandler");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    // The attempt is counted immediately before the system is asked, refusals included.
    expect(SharingTestHooks.openInPresentationAttempts).toBe(1);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(SharingTestHooks.lastSharePresentation?.kind).toBe("open");
    expect(SharingTestHooks.lastSharePresentation?.items).toEqual([
      { name: "original.txt", mimeType: "public.plain-text" },
    ]);
    await expectBalancedLifetime();
    expect(SharingTestHooks.openInSessionsLive).toBe(0);
    expect(SharingTestHooks.openInAccessLeases).toBe(0);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    // No menu was shown, so no delegate callback arrived.
    expect(SharingTestHooks.openInCallbacks()).toEqual([]);
    expect(await file.text()).toBe(SOURCE_TEXT);
  });

  it("AS-20 recovery: the arm is consumed once and the next open runs the whole path again", async () => {
    SharingTestHooks.failNextOpenInPresentation();
    expect((await settle(Sharing.openWith(file))).outcome).toBe("noHandler");
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    await expectBalancedLifetime();

    // The follow-up is refused only because it is armed again: the first refusal left no
    // reservation, session or lease that could block it, and it reaches presentation.
    SharingTestHooks.failNextOpenInPresentation();
    const next = await settle(Sharing.openWith(file));
    expect(next.outcome).toBe("noHandler");
    expect(next.settlements).toBe(1);
    expect(SharingTestHooks.openInPresentationAttempts).toBe(2);
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    await expectBalancedLifetime();
    expect(await file.text()).toBe(SOURCE_TEXT);
  });

  it("ADR-0013: open with makes no share copy and leaves the original as it was", async () => {
    const staging = FileSystem.directory(SharingTestHooks.stagingDirectory);

    const listStaging = async () =>
      staging.exists ? (await staging.list()).map((entry) => entry.basename).sort() : [];

    const before = (await batchIds()).sort();
    const stagedBefore = await listStaging();
    const hash = await file.hash("sha256");
    SharingTestHooks.failNextOpenInPresentation();

    expect((await settle(Sharing.openWith(file))).outcome).toBe("noHandler");
    // The menu was asked to open the original, by its own name.
    expect(SharingTestHooks.openInPresentationAttempts).toBe(1);
    expect(SharingTestHooks.lastSharePresentation?.kind).toBe("open");
    expect(SharingTestHooks.lastSharePresentation?.items.map((item) => item.name)).toEqual([
      "original.txt",
    ]);
    expect((await batchIds()).sort()).toEqual(before);
    expect(await listStaging()).toEqual(stagedBefore);
    expect(file.uri).toBe(`${root.uri}original.txt`);
    expect(await file.hash("sha256")).toBe(hash);
    await expectBalancedLifetime();
  });

  it("AS-3 / ADR-0001: the activity error survives a late abort, retains the batch and frees the gate", async () => {
    const before = await batchIds();
    const started = Date.now();
    const controller = new AbortController();
    SharingTestHooks.failNextActivityCompletion();
    SharingTestHooks.holdNextShare("after-presentation", 30_000);
    const pending = Sharing.share(file, { signal: controller.signal });
    const settlement = settle(pending);

    try {
      const held = await awaitShareHeld(pending, 10_000);
      expect(held.stage).toBe("after-presentation");
      // This main-queue read runs after the injected completion and disappearance.
      expect(await PickerTestHooks.hasPresentation()).toBe(false);
      expect(SharingTestHooks.liveOperations).toBe(1);
      controller.abort();
    } finally {
      SharingTestHooks.releaseHold();
    }

    const result = await settlement;
    const settled = Date.now();

    // No sharing-only codes: the activity's NSError goes through FileSystemError.convert,
    // which maps a domain that is neither POSIX nor Cocoa to `unknown`.
    expect(result.outcome).toBe("unknown");
    expect(result.message).toContain("Injected activity completion failure");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(false);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
    expect(SharingTestHooks.openInPresentationAttempts).toBe(0);
    expect(SharingTestHooks.lastSharePresentation?.kind).toBe("share");
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    // A presented batch is never discarded on settlement; retention owns it.
    expect(SharingTestHooks.shareCleanupAttempts).toBe(0);

    const left = await newBatches(before);
    expect(left.length).toBe(1);
    const id = left[0] ?? "";
    await waitUntil(
      async () =>
        (await SharingTestHooks.listBatches()).find((record) => record.id === id)?.pinned === false,
      5000,
    );
    const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === id);
    expect(record?.state).toBe("presented");
    expect(record?.itemCount).toBe(1);
    const expiresAt = record?.expiresAt ?? 0;
    expect(expiresAt).toBeGreaterThanOrEqual(started + DAY - 1000);
    expect(expiresAt).toBeLessThanOrEqual(settled + DAY + 1000);

    // Before its expiry the sweep keeps it; at its expiry the sweep removes it.
    await SharingTestHooks.sweep(expiresAt - 1000);
    expect(await batchIds()).toContain(id);
    await SharingTestHooks.sweep(expiresAt + 1);
    expect(await batchIds()).not.toContain(id);
    expect(await file.text()).toBe(SOURCE_TEXT);
  });

  it("AS-3 recovery: the arm is consumed once and the next share reaches presentation", async () => {
    const before = await batchIds();
    SharingTestHooks.failNextActivityCompletion();
    expect((await settle(Sharing.share(file))).outcome).toBe("unknown");
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(false);
    await expectBalancedLifetime();

    // The follow-up is unaffected by the consumed arm. It is declined at presentation so no
    // sheet appears: it prepares, is counted, then discards its batch and frees the gate.
    SharingTestHooks.declineNextSharePresentation();
    const next = await settle(Sharing.share(file));
    expect(next.outcome).toBe("ioError");
    expect(next.message).toContain("declined to present");
    expect(next.settlements).toBe(1);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(2);
    expect(SharingTestHooks.shareCleanupAttempts).toBe(1);
    await expectBalancedLifetime();

    // Only the errored share's presented batch remains; remove it.
    const left = await newBatches(before);
    expect(left.length).toBe(1);
    await waitUntil(
      async () =>
        (await SharingTestHooks.listBatches()).find((record) => record.id === left[0])?.pinned ===
        false,
      5000,
    );
    const record = (await SharingTestHooks.listBatches()).find((entry) => entry.id === left[0]);
    expect(record?.state).toBe("presented");
    await SharingTestHooks.sweep((record?.expiresAt ?? Date.now() + DAY) + 1);
    expect(await newBatches(before)).toEqual([]);
  });
});
