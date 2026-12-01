import { Network } from "react-native-nitro-file-manager";
import type { BackgroundUploadRecord } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import type { TransferHoldStage } from "../../../test-hooks/testing";
import { eventually, HOLD_TIMEOUT_MS } from "./backgroundDownloadSupport";
import { RecordedUploadsSchema, UploadSummarySchema } from "./fixtureServerSchemas";
import type { RecordedUpload, UploadSummary } from "./fixtureServerSchemas";
import { BASE } from "./networkHarnessSupport";

/**
 * Helpers for the background upload suites. Records and snapshots outlive a test, a reload and
 * the process, so every test starts under an id of its own and every suite resets the native
 * state around each test with `NetworkTestHooks.resetBackgroundUploads()`.
 */

/** The record the library holds for the upload `id`, or undefined when it holds none. */
export async function uploadRecordOf(id: string): Promise<BackgroundUploadRecord | undefined> {
  const records = await Network.pendingBackgroundUploads();

  return records.find((record) => record.id === id);
}

/** Wait until the upload record of `id` reaches `state`. */
export function storedUpload(
  id: string,
  state: BackgroundUploadRecord["state"],
): Promise<BackgroundUploadRecord | undefined> {
  return eventually(
    () => uploadRecordOf(id),
    (record) => record?.state === state,
  );
}

/** How many snapshots of upload bodies the library holds. */
export function snapshots(): Promise<number> {
  return NetworkTestHooks.countBackgroundUploadSnapshots();
}

/**
 * Start a background upload and resolve once an attempt is parked at `stage`, with its promise
 * as `upload`. The promise is wrapped because awaiting a promise of a promise would wait for the
 * upload itself. The caller releases the hold with `releaseUploadHolds()`. An upload that
 * rejects while nothing awaits it yet is not reported as unhandled.
 */
export async function parkedUpload<T>(
  stage: TransferHoldStage,
  start: () => Promise<T>,
): Promise<{ upload: Promise<T> }> {
  NetworkTestHooks.holdNextBackgroundUpload(stage, HOLD_TIMEOUT_MS);
  const upload = start();
  upload.catch(() => {});
  await NetworkTestHooks.awaitBackgroundUploadHold(stage, HOLD_TIMEOUT_MS);

  return { upload };
}

export function releaseUploadHolds(): void {
  NetworkTestHooks.releaseBackgroundUploadHolds();
}

/**
 * Start a background upload, drop its start promise the way a JS reload does, and return once
 * it is parked after its snapshot with no JS waiting on it.
 */
export async function parkedUploadWithNoWaiter<T>(
  id: string,
  start: () => Promise<T>,
): Promise<void> {
  await parkedUpload("after-first-chunk", start);
  await NetworkTestHooks.detachBackgroundUploadWaiters(id);
}

/** Each request the fixture server's `/upload` route recorded under `?record=<id>`, oldest first. */
export async function uploadRequests(record: string): Promise<Array<RecordedUpload>> {
  const response = await fetch(`${BASE}/requests/${encodeURIComponent(record)}`);

  return parse(RecordedUploadsSchema, await response.json());
}

/** What the fixture server's `/upload` route last received in whole under `?record=<id>`. */
export async function uploadSummary(record: string): Promise<UploadSummary> {
  const response = await fetch(`${BASE}/uploads/${encodeURIComponent(record)}`);

  if (response.status !== 200) {
    throw new Error(`The fixture server received no whole upload under ${record}`);
  }

  return parse(UploadSummarySchema, await response.json());
}

/** `length` bytes of a pattern that differs by `seed`. */
export function pattern(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff;
  }

  return bytes;
}
