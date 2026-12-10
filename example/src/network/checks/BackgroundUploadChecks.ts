import { PermissionsAndroid, Platform } from "react-native";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { BackgroundUploadResult, File } from "react-native-nitro-file-manager";
import { array, boolean, literal, number, object, parse, string } from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

// Sent to example/harness-server.mjs, which reads it slowly so it outlives the process; the
// Argent tests' scripts read the same record id.
export const backgroundUploadFixture = {
  id: "an2-upload",
  record: "an2",
  name: "an2-upload.bin",
  size: 8 * 1024 * 1024,
  // Milliseconds the server waits after each chunk: about a minute for the whole body.
  slowMs: 200,
} as const;

const ANDROID = Platform.OS === "android";

// Each runner's fixture server, as the Harness suites reach it.
const BASE = ANDROID ? "http://10.0.2.2:8766" : "http://localhost:8765";

const URL = `${BASE}/upload?status=201&slow=${backgroundUploadFixture.slowMs}&record=${backgroundUploadFixture.record}`;

const REQUESTS = `${BASE}/requests/${backgroundUploadFixture.record}`;

const RECEIVED = `${BASE}/uploads/${backgroundUploadFixture.record}`;

const START_TIMEOUT_MS = 30_000;

const ledgerSchema = object({
  version: literal(1),
  // A later process proves the first one ended.
  process: string(),
});

type Ledger = InferOutput<typeof ledgerSchema>;

type StartSignals = { snapshotComplete: boolean; failure: string | undefined };

const requestsSchema = array(object({ bytes: number(), finished: boolean() }));

const receivedSchema = object({ size: number(), sha256: string() });

function requireCheck(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`AN-2: ${message}`);
  }
}

function folder() {
  return FileSystem.directory(`${FileSystem.documentDirectory}an2-qa/`);
}

function source(): File {
  return FileSystem.file(`${folder().uri}${backgroundUploadFixture.name}`);
}

function ledgerFile(): File {
  return FileSystem.file(`${folder().uri}ledger.json`);
}

async function readLedger(): Promise<Ledger | undefined> {
  const file = ledgerFile();

  if (!file.exists) {
    return undefined;
  }

  return parse(ledgerSchema, JSON.parse(await file.text()));
}

async function receivedRequests(): Promise<Array<{ bytes: number; finished: boolean }>> {
  const response = await fetch(REQUESTS);

  return parse(requestsSchema, await response.json());
}

async function recordState(): Promise<string> {
  const records = await Network.pendingBackgroundUploads();

  return records.find((record) => record.id === backgroundUploadFixture.id)?.state ?? "none";
}

async function forgetRecord(): Promise<void> {
  const controller = new AbortController();
  controller.abort();

  try {
    await Network.attachBackgroundUpload(backgroundUploadFixture.id, { signal: controller.signal });
  } catch {
    // Nothing held, cancelled or failed: none leaves a record.
  }
}

// A pattern, so a body that arrives out of order shows in its digest.
function fixtureBytes(): Uint8Array {
  const bytes = new Uint8Array(backgroundUploadFixture.size);

  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = (index * 31 + 11) & 0xff;
  }

  return bytes;
}

// AN-2. A ledger in the fixture folder survives the kill and names the process that started it.
export class BackgroundUploadChecks {
  details: Array<string> = [];
  private started: Promise<BackgroundUploadResult> | undefined;
  private stateOnMount = "none";

  async prepare(): Promise<string> {
    const root = folder();

    if (!root.exists) {
      root.create({ intermediates: true });
    }

    const ledger = await readLedger();
    this.stateOnMount = await recordState();

    return ledger === undefined ? "an2 ready: fresh" : "an2 ready: started";
  }

  async reset(): Promise<string> {
    await this.removeRun();
    await fetch(REQUESTS, { method: "DELETE" });
    await source().writeBytes(fixtureBytes());
    requireCheck((await recordState()) === "none", "A record survived the reset.");
    requireCheck((await receivedRequests()).length === 0, "The fixture server kept old requests.");
    this.details = ["no record, no requests, a fresh source file"];

    return "an2 baseline: ok";
  }

  async start(onProgress: (bytesDone: number) => void): Promise<string> {
    requireCheck((await readLedger()) === undefined, "Start a new run first.");
    requireCheck(Network.supportsBackgroundUploads, "This device has no background uploads.");
    requireCheck(source().exists, "Start a new run first: the source file is missing.");

    if (Platform.OS === "android" && Platform.Version >= 33) {
      // The app asks for the permission itself; the library never does.
      await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS");
    }

    // Written from the upload's callbacks, read by the loop below.
    const seen: StartSignals = { snapshotComplete: false, failure: undefined };

    this.started = Network.backgroundUpload(source(), URL, {
      id: backgroundUploadFixture.id,
      onProgress: (progress) => {
        // The first update, bytesDone 0, says the snapshot is complete.
        seen.snapshotComplete = true;
        onProgress(progress.bytesDone);
      },
    });

    this.started.catch((cause: unknown) => {
      seen.failure = messageOf(cause);
    });

    const deadline = Date.now() + START_TIMEOUT_MS;
    let arriving = false;

    while (!arriving && seen.failure === undefined && Date.now() < deadline) {
      await wait(200);
      arriving = seen.snapshotComplete && ((await receivedRequests())[0]?.bytes ?? 0) > 0;
    }

    requireCheck(seen.failure === undefined, `The upload failed: ${seen.failure}`);
    requireCheck(arriving, "The server received no bytes in time.");
    requireCheck((await recordState()) === "active", "The record is not active.");
    await ledgerFile().writeText(
      JSON.stringify({ version: 1, process: PickerTestHooks.nativeProcess.id } satisfies Ledger),
    );
    this.details = [`started in process ${PickerTestHooks.nativeProcess.pid}`];

    return "an2 start: ok";
  }

  // iOS: the system kept the transfer, so the server saw one request to its end. Android: the job
  // ran again with no screen and resent the snapshot, so the record completed before this mounted.
  async attachAfterKill(): Promise<string> {
    const ledger = await readLedger();
    requireCheck(ledger !== undefined, "No upload was started in an earlier process.");

    requireCheck(
      PickerTestHooks.nativeProcess.id !== ledger.process,
      "The process that started the upload is still running.",
    );

    const stateOnLaunch = this.stateOnMount;
    const result = await Network.attachBackgroundUpload(backgroundUploadFixture.id);
    const requests = await receivedRequests();
    const received = parse(receivedSchema, await (await fetch(RECEIVED)).json());

    this.details = [
      `an2 state on launch: ${stateOnLaunch}`,
      `an2 requests: ${requests.length}`,
      `an2 status: ${result.status}`,
      `an2 received: ${received.size} bytes`,
    ];

    requireCheck(result.status === 201, "The attach resolved with another status.");
    requireCheck(!("body" in result), "The reply carries a body.");
    requireCheck(requests.at(-1)?.finished === true, "The server did not receive the whole body.");
    requireCheck(
      received.size === backgroundUploadFixture.size,
      "The server received another size.",
    );
    requireCheck(
      received.sha256 === (await source().hash("sha256")),
      "The server received other bytes.",
    );

    if (ANDROID) {
      requireCheck(stateOnLaunch === "completed", "The upload was not finished before launch.");
    } else {
      // One request also shows that this launch found the transfer the system finished.
      requireCheck(requests.length === 1, "The body was sent again.");
    }

    requireCheck((await recordState()) === "none", "The record outlived its delivery.");

    return "an2 after kill: ok";
  }

  async cleanup(): Promise<string> {
    await this.removeRun();
    this.details = [];

    return "an2 cleanup: ok";
  }

  // A run that waits for its kill keeps its ledger, record and source file.
  async cleanupUnlessStarted(): Promise<void> {
    if ((await readLedger()) === undefined) {
      await this.removeRun();
    }
  }

  private async removeRun(): Promise<void> {
    await forgetRecord();
    await source().remove({ idempotent: true });
    await ledgerFile().remove({ idempotent: true });
    this.started = undefined;
  }
}
