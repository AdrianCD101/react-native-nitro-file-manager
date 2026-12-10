import { expect, waitUntil } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { names } from "./pickerHarnessSupport";

/** Generous: a hold that is never released fails its pick after this long. */
export const HOLD_TIMEOUT = 30_000;

export interface Settlement<T> {
  /** Resolves when the pick settles; never rejects. */
  settled: Promise<
    { outcome: "fulfilled"; value: T } | { outcome: "rejected"; error: FileSystemError }
  >;
  readonly settlements: number;
}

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

export async function awaitHeldAt(stage: string): Promise<void> {
  const held = await PickerTestHooks.awaitPickHold(10_000);
  expect(held.state).toBe("held");
  expect(held.stage).toBe(stage);
  expect(PickerTestHooks.pickHoldStatus.state).toBe("held");
}

export async function gateFree(): Promise<void> {
  await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 5000);
}

export async function stagingEmpty(staging: Directory): Promise<void> {
  await waitUntil(async () => (await names(staging)).length === 0, 5000);
}

/** A staging-shaped directory an earlier, dead process might have left behind. */
export const ABANDONED_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

export async function seedAbandonedStaging(staging: Directory): Promise<Directory> {
  const abandoned = FileSystem.directory(`${staging.uri}${ABANDONED_ID}/`);
  abandoned.create({ intermediates: true });
  await abandoned.createFile("partial.bin").writeText("abandoned partial copy\n");

  return abandoned;
}
