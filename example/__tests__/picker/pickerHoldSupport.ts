import { expect, waitUntil } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { names } from "./pickerHarnessSupport";

/** Helpers for the suites that drive `PickerTestHooks` holds and faults. */

/** Generous: a hold that is never released fails its pick after this long. */
export const HOLD_TIMEOUT = 30_000;

export interface Settlement<T> {
  /** Resolves when the pick settles; never rejects. */
  settled: Promise<
    { outcome: "fulfilled"; value: T } | { outcome: "rejected"; error: FileSystemError }
  >;
  /** How many times the pick settled; a second settlement would show as 2. */
  readonly settlements: number;
}

/** Starts nothing itself: wraps a pick promise so a test can hold it and inspect it later. */
export function tracked<T>(pick: Promise<T>): Settlement<T> {
  const counter = { settlements: 0 };

  const settled = pick.then(
    (value) => {
      counter.settlements += 1;

      return { outcome: "fulfilled" as const, value };
    },
    (cause: unknown) => {
      counter.settlements += 1;

      if (cause instanceof FileSystemError) {
        return { outcome: "rejected" as const, error: cause };
      }

      throw cause;
    },
  );

  return {
    settled,
    get settlements() {
      return counter.settlements;
    },
  };
}

/** Waits for a pick to park at `stage` and returns once the hold reads `held`. */
export async function awaitHeldAt(stage: string): Promise<void> {
  const held = await PickerTestHooks.awaitPickHold(10_000);
  expect(held.state).toBe("held");
  expect(held.stage).toBe(stage);
  expect(PickerTestHooks.pickHoldStatus.state).toBe("held");
}

/** Waits until the shared presentation gate is free. */
export async function gateFree(): Promise<void> {
  await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 5000);
}

/** Waits until the import staging directory has no entries. */
export async function stagingEmpty(staging: Directory): Promise<void> {
  await waitUntil(async () => (await names(staging)).length === 0, 5000);
}

/** A staging-shaped directory an earlier, dead process might have left behind. */
export const ABANDONED_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

export async function seedAbandonedStaging(staging: Directory): Promise<Directory> {
  const abandoned = FileSystem.createDirectory(`${staging.uri}${ABANDONED_ID}/`);
  abandoned.create({ intermediates: true });
  await abandoned.createFile("partial.bin").writeText("abandoned partial copy\n");

  return abandoned;
}
