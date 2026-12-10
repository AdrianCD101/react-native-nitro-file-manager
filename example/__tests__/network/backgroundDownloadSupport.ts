import { Network } from "react-native-nitro-file-manager";
import type { BackgroundDownloadRecord } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import type { TransferHoldStage } from "../../../test-hooks/testing";

// Records outlive a test, a reload and the process, so every test uses an id of its own.
export const HOLD_TIMEOUT_MS = 30_000;

const POLL_MS = 100;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function backgroundId(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function recordOf(id: string): Promise<BackgroundDownloadRecord | undefined> {
  const records = await Network.pendingBackgroundDownloads();

  return records.find((record) => record.id === id);
}

export async function eventually<T>(
  value: () => Promise<T>,
  accept: (current: T) => boolean,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let current = await value();

  while (!accept(current)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting; last value was ${JSON.stringify(current)}`);
    }

    await sleep(POLL_MS);
    current = await value();
  }

  return current;
}

export function stored(
  id: string,
  state: BackgroundDownloadRecord["state"],
): Promise<BackgroundDownloadRecord | undefined> {
  return eventually(
    () => recordOf(id),
    (record) => record?.state === state,
  );
}

// The promise is wrapped: awaiting a promise of a promise would wait for the download itself.
export async function parked<T>(
  stage: TransferHoldStage,
  start: () => Promise<T>,
): Promise<{ download: Promise<T> }> {
  NetworkTestHooks.holdNextBackgroundDownload(stage, HOLD_TIMEOUT_MS);
  const download = start();
  download.catch(() => {});
  await NetworkTestHooks.awaitBackgroundDownloadHold(stage, HOLD_TIMEOUT_MS);

  return { download };
}

export function releaseHolds(): void {
  NetworkTestHooks.releaseBackgroundDownloadHolds();
}

export async function parkedWithNoWaiter<T>(id: string, start: () => Promise<T>): Promise<void> {
  await parked("after-first-chunk", start);
  await NetworkTestHooks.detachBackgroundDownloadWaiters(id);
}
