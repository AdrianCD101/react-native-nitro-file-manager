import { Network } from "react-native-nitro-file-manager";
import type { BackgroundUploadRecord } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import type { TransferHoldStage } from "../../../test-hooks/testing";
import { eventually, HOLD_TIMEOUT_MS } from "./backgroundDownloadSupport";
import { RecordedUploadsSchema, UploadSummarySchema } from "./fixtureServerSchemas";
import type { RecordedUpload, UploadSummary } from "./fixtureServerSchemas";
import { BASE } from "./networkHarnessSupport";

// Records and snapshots outlive a test, a reload and the process, so every test uses its own id.

export async function uploadRecordOf(id: string): Promise<BackgroundUploadRecord | undefined> {
  const records = await Network.pendingBackgroundUploads();

  return records.find((record) => record.id === id);
}

export function storedUpload(
  id: string,
  state: BackgroundUploadRecord["state"],
): Promise<BackgroundUploadRecord | undefined> {
  return eventually(
    () => uploadRecordOf(id),
    (record) => record?.state === state,
  );
}

export function snapshots(): Promise<number> {
  return NetworkTestHooks.countBackgroundUploadSnapshots();
}

// The promise is wrapped: awaiting a promise of a promise would wait for the upload itself.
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

export async function parkedUploadWithNoWaiter<T>(
  id: string,
  start: () => Promise<T>,
): Promise<void> {
  await parkedUpload("after-first-chunk", start);
  await NetworkTestHooks.detachBackgroundUploadWaiters(id);
}

// Oldest first.
export async function uploadRequests(record: string): Promise<Array<RecordedUpload>> {
  const response = await fetch(`${BASE}/requests/${encodeURIComponent(record)}`);

  return parse(RecordedUploadsSchema, await response.json());
}

// The last whole upload the server received under the record.
export async function uploadSummary(record: string): Promise<UploadSummary> {
  const response = await fetch(`${BASE}/uploads/${encodeURIComponent(record)}`);

  if (response.status !== 200) {
    throw new Error(`The fixture server received no whole upload under ${record}`);
  }

  return parse(UploadSummarySchema, await response.json());
}

export function pattern(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff;
  }

  return bytes;
}
