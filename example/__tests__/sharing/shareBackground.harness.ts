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

import { codeOfSync, setupCacheRoot } from "../harnessSupport";
import { batchIds } from "./sharingHarnessSupport";
import { expectBalancedLifetime, setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

// `simulateBackground()` runs the native observer a real Home press does. Every released worker
// is aborted first or meets a simulated background, so no case can show a real sheet.
const HOLD_TIMEOUT = 30_000;

// Both platforms reject a presenter check with no foreground host the same way (ADR-0002).
const NO_FOREGROUND_CODE = "notForeground";

const NO_FOREGROUND_MESSAGE = "The app must be in the foreground; wait for AppState 'active'";

interface Settlement {
  code: string;
  message: string;
}

function tracked(file: File, signal: AbortSignal) {
  const counter = { settlements: 0 };

  const settled = (async (): Promise<Settlement> => {
    try {
      await Sharing.share(file, { signal });
      counter.settlements += 1;

      return { code: "fulfilled", message: "" };
    } catch (error) {
      counter.settlements += 1;

      if (error instanceof FileSystemError) {
        return { code: error.code, message: error.message };
      }

      throw error;
    }
  })();

  return { counter, settled };
}

async function settledCode(request: Promise<unknown>): Promise<string> {
  try {
    await request;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }

  return "fulfilled";
}

async function removed(id: string): Promise<boolean> {
  return !(await batchIds()).includes(id);
}

describe("AS-14 / SH13: a held preparation released by the app moving to the background", () => {
  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-background");
  const controllers: Array<AbortController> = [];
  let file: File;

  /** A share signal this suite aborts before any release, so a failed case shows no sheet. */
  function signal(): AbortController {
    const controller = new AbortController();
    controllers.push(controller);

    return controller;
  }

  beforeAll(async () => {
    file = root.createFile("source.txt");
    await file.writeText("background source\n");
  });

  afterEach(() => {
    for (const controller of controllers.splice(0)) {
      controller.abort();
    }

    SharingTestHooks.reset();
  });

  setupBalancedLifetimeCheck();

  it("arms the background release only while a share is held", async () => {
    expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(false);
    expect(codeOfSync(() => SharingTestHooks.releaseHoldOnBackground())).toBe("invalidArgument");

    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    expect(codeOfSync(() => SharingTestHooks.releaseHoldOnBackground())).toBe("invalidArgument");
    expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(false);

    const controller = signal();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      controller.abort();
      expect((await share.settled).code).toBe("cancelled");

      SharingTestHooks.releaseHoldOnBackground();
      expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(true);
      expect(SharingTestHooks.holdStatus.state).toBe("held");
    } finally {
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    // A manual release clears the pending background release.
    expect(SharingTestHooks.holdStatus.state).toBe("released");
    expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(false);
    await waitUntil(() => removed(id), 5000);
    expect(share.counter.settlements).toBe(1);
  });

  it("a background with nothing armed leaves the share parked", async () => {
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const controller = signal();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      await SharingTestHooks.simulateBackground();
      expect(SharingTestHooks.backgroundSimulated).toBe(true);
      // Only an arm releases: the background observers alone do not.
      expect(SharingTestHooks.holdStatus.state).toBe("held");
      expect(SharingTestHooks.holdStatus.batchId).toBe(id);
      controller.abort();
      expect((await share.settled).code).toBe("cancelled");
      await SharingTestHooks.simulateForeground();
      expect(SharingTestHooks.backgroundSimulated).toBe(false);
    } finally {
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    await waitUntil(() => removed(id), 5000);
    expect(share.counter.settlements).toBe(1);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
  });

  it("reset clears the background arm and ends a simulated background", async () => {
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const controller = signal();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      controller.abort();
      expect((await share.settled).code).toBe("cancelled");
      SharingTestHooks.releaseHoldOnBackground();
      expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(true);
      SharingTestHooks.reset();
      expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(false);
      expect(SharingTestHooks.holdStatus.state).toBe("idle");
    } finally {
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    await waitUntil(() => removed(id), 5000);

    // A simulated background makes the presenter check fail until reset ends it.
    await SharingTestHooks.simulateBackground();
    expect(SharingTestHooks.backgroundSimulated).toBe(true);
    SharingTestHooks.reset();
    expect(SharingTestHooks.backgroundSimulated).toBe(false);
    SharingTestHooks.declineNextSharePresentation();
    expect(await settledCode(Sharing.share(file))).toBe("ioError");
    expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
  });

  it("AS-14: released in the background before presentation, the share fails once and nothing is presented", async () => {
    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);
    const controller = signal();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      id = held.batchId ?? "";
      expect(held.stage).toBe("before-presentation");
      SharingTestHooks.releaseHoldOnBackground();
      expect(SharingTestHooks.holdStatus.state).toBe("held");

      await SharingTestHooks.simulateBackground();
      expect(SharingTestHooks.holdStatus.state).toBe("released");
      expect(SharingTestHooks.holdStatus.batchId).toBe(id);
      expect(SharingTestHooks.releaseOnBackgroundArmed).toBe(false);

      const settlement = await share.settled;
      expect(settlement.code).toBe(NO_FOREGROUND_CODE);
      expect(settlement.message).toContain(NO_FOREGROUND_MESSAGE);
      expect(share.counter.settlements).toBe(1);

      expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
      expect(SharingTestHooks.lastSharePresentation).toBeUndefined();
      await waitUntil(() => removed(id), 5000);
    } finally {
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    await SharingTestHooks.simulateForeground();
    await expectBalancedLifetime();
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(share.counter.settlements).toBe(1);

    // Declined, as a Harness case cannot dismiss a real sheet.
    SharingTestHooks.declineNextSharePresentation();
    expect(await settledCode(Sharing.share(file))).toBe("ioError");
    expect(SharingTestHooks.sharePresentationAttempts).toBe(1);
    expect(SharingTestHooks.lastSharePresentation?.items).toEqual([
      { name: "source.txt", mimeType: "text/plain" },
    ]);
  });

  it("AS-14: released in the background before the first read, the copy finishes and the share fails once", async () => {
    const before = await batchIds();
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const controller = signal();
    const share = tracked(file, controller.signal);
    let id = "";

    try {
      id = (await SharingTestHooks.awaitHold(10_000)).batchId ?? "";
      expect(before).not.toContain(id);
      SharingTestHooks.releaseHoldOnBackground();
      await SharingTestHooks.simulateBackground();
      expect(SharingTestHooks.holdStatus.state).toBe("released");

      const settlement = await share.settled;
      expect(settlement.code).toBe(NO_FOREGROUND_CODE);
      expect(settlement.message).toContain(NO_FOREGROUND_MESSAGE);
      expect(share.counter.settlements).toBe(1);
      expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
      await waitUntil(() => removed(id), 5000);
    } finally {
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    await SharingTestHooks.simulateForeground();
    await expectBalancedLifetime();
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(share.counter.settlements).toBe(1);
  });

  it("a share or open started in the background fails before preparing anything", async () => {
    const before = await batchIds();
    await SharingTestHooks.simulateBackground();

    try {
      const share = tracked(file, signal().signal);
      const settlement = await share.settled;
      expect(settlement.code).toBe(NO_FOREGROUND_CODE);
      expect(settlement.message).toContain(NO_FOREGROUND_MESSAGE);
      expect(share.counter.settlements).toBe(1);
      expect(await settledCode(Sharing.openWith(file))).toBe(NO_FOREGROUND_CODE);
      expect(await batchIds()).toEqual(before);
      expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
      expect(SharingTestHooks.openInPresentationAttempts).toBe(0);
    } finally {
      await SharingTestHooks.simulateForeground();
    }

    await expectBalancedLifetime();
  });
});
