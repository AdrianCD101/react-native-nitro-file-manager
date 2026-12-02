import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Network, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { NetworkTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { backgroundId, eventually, HOLD_TIMEOUT_MS } from "./backgroundDownloadSupport";
import {
  pattern,
  releaseUploadHolds,
  snapshots,
  uploadRecordOf,
  uploadRequests,
  uploadSummary,
} from "./backgroundUploadSupport";
import { abortedSignal, BASE, recordId } from "./networkHarnessSupport";

const SIZE = 2 * 1024 * 1024;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** A folder outside the app container, so a file picked from it is reached through its scope. */
function outsideContainerUri(): string {
  const match = /^(file:\/\/.*\/data)\/Containers\/Data\/Application\/[^/]+\//.exec(
    FileSystem.cacheDirectory,
  );

  if (match === null) {
    throw new Error(`Unexpected cache directory ${FileSystem.cacheDirectory}`);
  }

  return `${match[1]}/tmp/nfm-background-upload-picked/`;
}

/**
 * Start a slow upload recorded under `record`, and return once its body is arriving, with its
 * promise as `upload`: awaiting a promise of a promise would wait for the upload itself.
 */
async function arriving(id: string, record: string, file: File) {
  const pending = Network.backgroundUpload(file, `${BASE}/upload?record=${record}&slow=20`, {
    id,
  });

  pending.catch(() => {});
  await eventually(
    () => uploadRequests(record),
    (requests) => (requests[0]?.bytes ?? 0) > 0,
  );

  return { upload: pending };
}

describe("Network background uploads (iOS)", () => {
  const root = setupCacheRoot("harness-background-upload-ios");
  let sequence = 0;

  async function source(length: number): Promise<File> {
    sequence += 1;
    const file = FileSystem.file(`${root.uri}${sequence}.bin`);
    await file.writeBytes(pattern(length, sequence));

    return file;
  }

  beforeEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  afterEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  it("sends the snapshot again after the system cancelled the transfer, and completes", async () => {
    const id = backgroundId("system-cancel");
    const record = recordId("system-cancel");
    const file = await source(SIZE);
    const { upload: pending } = await arriving(id, record, file);
    await NetworkTestHooks.dropBackgroundUploadTransfer(id);
    // A stop from outside is not an error: the record stays, and the snapshot is sent again.
    expect((await pending).status).toBe(200);
    const requests = await uploadRequests(record);
    expect(requests.length).toBe(2);
    expect(requests[1]?.finished).toBe(true);
    expect(requests[1]?.bytes).toBe(SIZE);
    expect((await uploadSummary(record)).sha256).toBe(await file.hash("sha256"));
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("leaves an upload it sent again without a transfer when the system cancels that one before any byte", async () => {
    const id = backgroundId("cancelled-twice");
    const record = recordId("cancelled-twice");
    const { upload: pending } = await arriving(id, record, await source(SIZE));

    // The attempt the library starts after the first cancel parks before it sends.
    NetworkTestHooks.holdNextBackgroundUpload("after-first-chunk", HOLD_TIMEOUT_MS);

    try {
      await NetworkTestHooks.dropBackgroundUploadTransfer(id);
      await NetworkTestHooks.awaitBackgroundUploadHold("after-first-chunk", HOLD_TIMEOUT_MS);
      await NetworkTestHooks.dropBackgroundUploadTransfer(id);
    } finally {
      releaseUploadHolds();
    }

    // A transfer started again that sent no byte is not started again in this launch (ADR 0036,
    // as ADR 0032 has it for a download). The record stays active for the next launch, and no
    // request follows; one would reach the server within milliseconds.
    expect((await uploadRecordOf(id))?.state).toBe("active");
    await sleep(1000);
    expect((await uploadRequests(record)).length).toBe(1);
    expect((await uploadRecordOf(id))?.state).toBe("active");
    expect(await snapshots()).toBe(1);

    // The caller can still cancel it, and nothing is left.
    const attached = Network.attachBackgroundUpload(id, { signal: abortedSignal() });
    expect((await rejection(attached)).code).toBe("cancelled");
    expect((await rejection(pending)).code).toBe("cancelled");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("sends a snapshot of a file picked in place, reached through its security scope", async () => {
    const backing = FileSystem.directory(outsideContainerUri());
    const length = 64 * 1024 + 5;
    const record = recordId("scoped-source");
    let picked: File | undefined;
    PickerTestHooks.reset();

    try {
      await backing.remove({ idempotent: true });
      backing.create({ intermediates: true });
      const original = backing.createFile("picked.bin");
      await original.writeBytes(pattern(length, 13));
      PickerTestHooks.scriptNextSelection([original.uri], false);
      picked = await Picker.pickFile({ mode: "open" });

      if (picked === undefined) {
        throw new Error("Expected a picked file");
      }

      const result = await Network.backgroundUpload(picked, `${BASE}/upload?record=${record}`, {
        id: backgroundId("scoped-source"),
      });

      expect(result.status).toBe(200);
      const received = await uploadSummary(record);
      expect(received.size).toBe(length);
      expect(received.sha256).toBe(await original.hash("sha256"));
      expect(await snapshots()).toBe(0);
    } finally {
      if (picked !== undefined) {
        nativeEntryOf(picked).dispose();
      }

      PickerTestHooks.reset();
      await backing.remove({ idempotent: true });
    }
  });
});
