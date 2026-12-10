import { PermissionsAndroid, Platform } from "react-native";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { array, boolean, literal, object, parse, string } from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

// Served slowly by example/harness-server.mjs, so it outlives the process; the Argent tests'
// scripts read the same record id.
export const backgroundDownloadFixture = {
  id: "an1-download",
  record: "an1",
  name: "an1-download.bin",
  size: 16 * 1024 * 1024,
  // Milliseconds per 64 KiB: about a minute for the whole body.
  slowMs: 250,
} as const;

const ANDROID = Platform.OS === "android";

// Each runner's fixture server, as the Harness suites reach it.
const BASE = ANDROID ? "http://10.0.2.2:8766" : "http://localhost:8765";

const URL = `${BASE}/fixture/${backgroundDownloadFixture.size}?slow=${backgroundDownloadFixture.slowMs}&record=${backgroundDownloadFixture.record}`;

const REQUESTS = `${BASE}/requests/${backgroundDownloadFixture.record}`;

const START_TIMEOUT_MS = 30_000;

const SERVED_TIMEOUT_MS = 5000;

const ledgerSchema = object({
  version: literal(1),
  // A later process proves the first one ended.
  process: string(),
});

type Ledger = InferOutput<typeof ledgerSchema>;

type StartSignals = { received: number; failure: string | undefined };

const requestsSchema = array(object({ finished: boolean() }));

function requireCheck(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`AN-1: ${message}`);
  }
}

function folder() {
  return FileSystem.directory(`${FileSystem.documentDirectory}an1-qa/`);
}

function destination(): File {
  return FileSystem.file(`${folder().uri}${backgroundDownloadFixture.name}`);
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

async function servedRequests(): Promise<Array<{ finished: boolean }>> {
  const response = await fetch(REQUESTS);

  return parse(requestsSchema, await response.json());
}

// The server marks a request finished only after a pause, so the client can hold the body first.
async function servedToItsEnd(): Promise<Array<{ finished: boolean }>> {
  const deadline = Date.now() + SERVED_TIMEOUT_MS;
  let requests = await servedRequests();

  while (requests.at(-1)?.finished !== true && Date.now() < deadline) {
    await wait(200);
    requests = await servedRequests();
  }

  return requests;
}

async function recordState(): Promise<string> {
  const records = await Network.pendingBackgroundDownloads();

  return records.find((record) => record.id === backgroundDownloadFixture.id)?.state ?? "none";
}

async function forgetRecord(): Promise<void> {
  const controller = new AbortController();
  controller.abort();

  try {
    await Network.attachBackgroundDownload(backgroundDownloadFixture.id, {
      signal: controller.signal,
    });
  } catch {
    // Nothing held, cancelled or failed: none leaves a record.
  }
}

// AN-1. A ledger in the fixture folder survives the kill and names the process that started it.
export class BackgroundDownloadChecks {
  details: Array<string> = [];
  private started: Promise<File> | undefined;
  private stateOnMount = "none";

  async prepare(): Promise<string> {
    const root = folder();

    if (!root.exists) {
      root.create({ intermediates: true });
    }

    const ledger = await readLedger();
    this.stateOnMount = await recordState();

    return ledger === undefined ? "an1 ready: fresh" : "an1 ready: started";
  }

  async reset(): Promise<string> {
    await this.removeRun();
    await fetch(REQUESTS, { method: "DELETE" });
    requireCheck((await recordState()) === "none", "A record survived the reset.");
    requireCheck((await servedRequests()).length === 0, "The fixture server kept old requests.");
    this.details = ["no record, no file, no requests"];

    return "an1 baseline: ok";
  }

  async start(onProgress: (bytesDone: number) => void): Promise<string> {
    requireCheck((await readLedger()) === undefined, "Start a new run first.");
    requireCheck(Network.supportsBackgroundDownloads, "This device has no background downloads.");

    if (Platform.OS === "android" && Platform.Version >= 33) {
      // The app asks for the permission itself; the library never does.
      await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS");
    }

    // Written from the download's callbacks, read by the loop below.
    const seen: StartSignals = { received: 0, failure: undefined };

    this.started = Network.backgroundDownload(URL, destination(), {
      id: backgroundDownloadFixture.id,
      onProgress: (progress) => {
        seen.received = progress.bytesDone;
        onProgress(progress.bytesDone);
      },
    });

    this.started.catch((cause: unknown) => {
      seen.failure = messageOf(cause);
    });

    const deadline = Date.now() + START_TIMEOUT_MS;

    while (seen.received === 0 && seen.failure === undefined && Date.now() < deadline) {
      await wait(100);
    }

    requireCheck(seen.failure === undefined, `The download failed: ${seen.failure}`);
    requireCheck(seen.received > 0, "No bytes arrived in time.");
    requireCheck((await recordState()) === "active", "The record is not active.");
    await ledgerFile().writeText(
      JSON.stringify({ version: 1, process: PickerTestHooks.nativeProcess.id } satisfies Ledger),
    );
    this.details = [`started in process ${PickerTestHooks.nativeProcess.pid}`];

    return "an1 start: ok";
  }

  // iOS: the system kept the transfer, so the server saw one request to its end. Android: the job
  // ran again in a process with no screen, so the record was completed before this mounted.
  async attachAfterKill(): Promise<string> {
    const ledger = await readLedger();
    requireCheck(ledger !== undefined, "No download was started in an earlier process.");

    requireCheck(
      PickerTestHooks.nativeProcess.id !== ledger.process,
      "The process that started the download is still running.",
    );

    const stateOnLaunch = this.stateOnMount;
    const file = await Network.attachBackgroundDownload(backgroundDownloadFixture.id);
    const requests = await servedRequests();

    this.details = [
      `an1 state on launch: ${stateOnLaunch}`,
      `an1 requests: ${requests.length}`,
      `an1 file size: ${file.size ?? "missing"}`,
    ];

    requireCheck(file.uri === destination().uri, "The attach resolved with another file.");
    requireCheck(file.size === backgroundDownloadFixture.size, "The file is not complete.");
    requireCheck(requests.at(-1)?.finished === true, "The server did not finish the body.");

    if (ANDROID) {
      requireCheck(stateOnLaunch === "completed", "The download was not finished before launch.");
    } else {
      requireCheck(requests.length === 1, "The transfer was started again.");
    }

    requireCheck((await recordState()) === "none", "The record outlived its delivery.");

    return "an1 after kill: ok";
  }

  // Android left the job waiting after the kill; opening the app lets it run. An attach that
  // never resolves means the launch did not start the job.
  async attachAfterWait(onProgress: (bytesDone: number) => void): Promise<string> {
    const ledger = await readLedger();
    requireCheck(ledger !== undefined, "No download was started in an earlier process.");

    requireCheck(
      PickerTestHooks.nativeProcess.id !== ledger.process,
      "The process that started the download is still running.",
    );

    const stateOnLaunch = this.stateOnMount;

    requireCheck(
      stateOnLaunch === "active",
      `The download was ${stateOnLaunch} before launch; the job did not wait.`,
    );

    const file = await Network.attachBackgroundDownload(backgroundDownloadFixture.id, {
      onProgress: (progress) => {
        onProgress(progress.bytesDone);
      },
    });

    const requests = await servedToItsEnd();

    this.details = [
      `an1 state on launch: ${stateOnLaunch}`,
      `an1 requests: ${requests.length}`,
      `an1 file size: ${file.size ?? "missing"}`,
    ];

    requireCheck(file.uri === destination().uri, "The attach resolved with another file.");
    requireCheck(file.size === backgroundDownloadFixture.size, "The file is not complete.");
    requireCheck(requests.length >= 2, "No request after the kill continued the download.");
    requireCheck(requests.at(-1)?.finished === true, "The server did not finish the body.");
    requireCheck((await recordState()) === "none", "The record outlived its delivery.");

    return "an1 after wait: ok";
  }

  async cleanup(): Promise<string> {
    await this.removeRun();
    this.details = [];

    return "an1 cleanup: ok";
  }

  // A run that waits for its kill keeps its ledger, record and file.
  async cleanupUnlessStarted(): Promise<void> {
    if ((await readLedger()) === undefined) {
      await this.removeRun();
    }
  }

  private async removeRun(): Promise<void> {
    await forgetRecord();
    await destination().remove({ idempotent: true });
    await ledgerFile().remove({ idempotent: true });
    this.started = undefined;
  }
}
