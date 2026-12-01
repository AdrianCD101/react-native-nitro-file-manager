import { afterEach, expect, waitUntil } from "react-native-harness";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

/**
 * AS-22 instrumented resource lifetime. The gauges read live native state: bound share
 * or open operations that are not yet terminal, Open In sessions that still own a
 * controller and the gate, Open In source access leases, and the shared presentation
 * gate. They are not counters and `reset()` does not zero them, so a scenario that leaks
 * is visible in the next one. Native release is asynchronous (the gate is freed on the
 * main queue after the promise settles), so the check polls before it judges.
 * Source stays ASCII only.
 */
export interface SharingLifetime {
  liveOperations: number;
  openInSessionsLive: number;
  openInAccessLeases: number;
  gateHeld: boolean;
}

export const BALANCED: SharingLifetime = {
  liveOperations: 0,
  openInSessionsLive: 0,
  openInAccessLeases: 0,
  gateHeld: false,
};

export async function lifetime(): Promise<SharingLifetime> {
  return {
    liveOperations: SharingTestHooks.liveOperations,
    openInSessionsLive: SharingTestHooks.openInSessionsLive,
    openInAccessLeases: SharingTestHooks.openInAccessLeases,
    gateHeld: await PickerTestHooks.hasPresentation(),
  };
}

/**
 * Waits until the gauges read balanced, then asserts a fresh read, so a failure prints the
 * gauges rather than a timeout. A failed read ends the wait early; the fresh read then decides,
 * and throws if reading still fails.
 */
export async function expectBalancedLifetime(timeoutMs = 5000): Promise<void> {
  try {
    await waitUntil(
      async () => JSON.stringify(await lifetime()) === JSON.stringify(BALANCED),
      timeoutMs,
    );
  } catch {
    // Timed out, or a read failed: the read below decides.
  }

  expect(await lifetime()).toEqual(BALANCED);
}

/**
 * Registers an `afterEach` in the calling suite that releases any hold and requires the
 * gauges to read balanced once the scenario has settled. Call it once inside a `describe`.
 */
export function setupBalancedLifetimeCheck(): void {
  afterEach(async () => {
    SharingTestHooks.releaseHold();
    await PickerTestHooks.releasePresentation();
    await expectBalancedLifetime();
  });
}
