import { afterEach, expect, waitUntil } from "react-native-harness";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

// The gauges are live native state, not counters: `reset()` leaves them, so a leak shows next.
// Native release is asynchronous, so the check polls before it judges.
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

/** Asserts a fresh read after the wait, so a failure prints the gauges, not a timeout. */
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

/** Registers an `afterEach` balance check; call once inside a `describe`. */
export function setupBalancedLifetimeCheck(): void {
  afterEach(async () => {
    SharingTestHooks.releaseHold();
    await PickerTestHooks.releasePresentation();
    await expectBalancedLifetime();
  });
}
