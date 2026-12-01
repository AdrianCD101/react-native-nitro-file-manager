import { Network } from "react-native-nitro-file-manager";
import type { BackgroundDownloadRecord } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import type { TransferHoldStage } from "../../../test-hooks/testing";

/**
 * Helpers for the background download suites. Records outlive a test, a reload and the process,
 * so every test starts under an id of its own and every suite resets the native state around
 * each test with `NetworkTestHooks.resetBackgroundDownloads()`.
 */
export const HOLD_TIMEOUT_MS = 30_000;

const POLL_MS = 100;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** An id no other test or run has used. */
export function backgroundId(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** The record the library holds for `id`, or undefined when it holds none. */
export async function recordOf(id: string): Promise<BackgroundDownloadRecord | undefined> {
  const records = await Network.pendingBackgroundDownloads();

  return records.find((record) => record.id === id);
}

/** Read `value` until `accept` takes it; the last value is thrown in the error after `timeoutMs`. */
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

/** Wait until the record of `id` reaches `state`. */
export function stored(
  id: string,
  state: BackgroundDownloadRecord["state"],
): Promise<BackgroundDownloadRecord | undefined> {
  return eventually(
    () => recordOf(id),
    (record) => record?.state === state,
  );
}

/**
 * Start a background download and resolve once it is parked at `stage`, with its promise as
 * `download`. The promise is wrapped because awaiting a promise of a promise would wait for the
 * download itself. The caller releases the hold with `releaseHolds()`. A download that rejects
 * while nothing awaits it yet is not reported as unhandled.
 */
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

/**
 * Start a background download, drop its start promise the way a JS reload does, and return
 * once the download is parked after its first chunk with no JS waiting on it.
 */
export async function parkedWithNoWaiter<T>(id: string, start: () => Promise<T>): Promise<void> {
  await parked("after-first-chunk", start);
  await NetworkTestHooks.detachBackgroundDownloadWaiters(id);
}
