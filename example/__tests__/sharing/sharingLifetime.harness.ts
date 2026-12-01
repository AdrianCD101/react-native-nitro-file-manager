import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import {
  expectBalancedLifetime,
  lifetime,
  setupBalancedLifetimeCheck,
} from "./sharingLifetimeSupport";

/**
 * AS-22 instrumented resource lifetime, for every scenario that needs no share sheet:
 * gate, operations, Open In sessions and Open In source leases are balanced after each.
 * The `afterEach` below is the check; each case also asserts its own moment where a gauge
 * must be non-zero, so an always-zero getter fails. Sheet-window scenarios (reload with a
 * menu up, native sending) stay with the QA drivers. Source stays ASCII only.
 */
const HOLD_TIMEOUT = 30_000;

async function outcome(result: Promise<unknown>): Promise<string> {
  try {
    await result;

    return "fulfilled";
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }
}

describe("Sharing resource lifetime", () => {
  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    SharingTestHooks.reset();
  });

  afterAll(() => {
    SharingTestHooks.reset();
  });

  const root = setupCacheRoot("harness-share-lifetime");
  let file: File;

  setupBalancedLifetimeCheck();

  beforeAll(async () => {
    file = root.createFile("first.txt");
    await file.writeText("lifetime first\n");
  });

  it("starts balanced, and reset does not touch the gauges", async () => {
    await expectBalancedLifetime();
    SharingTestHooks.reset();
    expect(await lifetime()).toEqual({
      liveOperations: 0,
      openInSessionsLive: 0,
      openInAccessLeases: 0,
      gateHeld: false,
    });
  });

  it("a held share is one live operation; abort ends it while the worker stays parked", async () => {
    SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT);
    const controller = new AbortController();
    const share = outcome(Sharing.share(file, { signal: controller.signal }));

    const held = await SharingTestHooks.awaitHold(10_000);
    expect(held.state).toBe("held");
    expect(SharingTestHooks.liveOperations).toBe(1);
    expect(await PickerTestHooks.hasPresentation()).toBe(true);

    controller.abort();
    expect(await share).toBe("cancelled");
    expect(SharingTestHooks.liveOperations).toBe(0);

    SharingTestHooks.releaseHold();
    await expectBalancedLifetime();
  });
});
