import { Platform } from "react-native";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { array, literal, number, object, optional, parse, string } from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

export const resumeAfterKillFixture = {
  record: "an4",
  name: "an4-download.bin",
  size: 16 * 1024 * 1024,
  // Milliseconds per 64 KiB: about 25 seconds for the whole body, so the kill lands mid-download.
  slowMs: 100,
} as const;

// Each runner's fixture server, as the Harness suites reach it.
const BASE = Platform.OS === "android" ? "http://10.0.2.2:8766" : "http://localhost:8765";

const URL = `${BASE}/fixture/${resumeAfterKillFixture.size}?slow=${resumeAfterKillFixture.slowMs}&record=${resumeAfterKillFixture.record}`;

const REQUESTS = `${BASE}/requests/${resumeAfterKillFixture.record}`;

const START_TIMEOUT_MS = 30_000;

const ledgerSchema = object({
  version: literal(1),
  // A later process proves the first one ended.
  process: string(),
  resumeData: string(),
});

type Ledger = InferOutput<typeof ledgerSchema>;

type StartSignals = {
  received: number;
  stored: Promise<void> | undefined;
  failure: string | undefined;
};

const requestsSchema = array(
  object({ status: number(), headers: object({ range: optional(string()) }) }),
);

function requireCheck(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`AN-4: ${message}`);
  }
}

function folder() {
  return FileSystem.directory(`${FileSystem.documentDirectory}an4-qa/`);
}

function destination(): File {
  return FileSystem.file(`${folder().uri}${resumeAfterKillFixture.name}`);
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

async function servedRequests() {
  const response = await fetch(REQUESTS);

  return parse(requestsSchema, await response.json());
}

// AN-4. A ledger in the fixture folder keeps the resume data across the kill, as an app would.
export class ResumeAfterKillChecks {
  details: Array<string> = [];
  private running: { controller: AbortController; settled: Promise<void> } | undefined;

  async prepare(): Promise<string> {
    const root = folder();

    if (!root.exists) {
      root.create({ intermediates: true });
    }

    return (await readLedger()) === undefined ? "an4 ready: fresh" : "an4 ready: started";
  }

  async reset(): Promise<string> {
    await this.removeRun();
    await fetch(REQUESTS, { method: "DELETE" });
    requireCheck((await servedRequests()).length === 0, "The fixture server kept old requests.");
    this.details = ["no partial file, no file, no requests"];

    return "an4 baseline: ok";
  }

  async start(onProgress: (bytesDone: number) => void): Promise<string> {
    requireCheck((await readLedger()) === undefined, "Start a new run first.");

    // Written from the download's callbacks, read by the loop below.
    const seen: StartSignals = { received: 0, stored: undefined, failure: undefined };
    const controller = new AbortController();

    const download = Network.download(URL, destination(), {
      resumable: true,
      signal: controller.signal,
      onResumeData: (resumeData) => {
        seen.stored = ledgerFile().writeText(
          JSON.stringify({
            version: 1,
            process: PickerTestHooks.nativeProcess.id,
            resumeData,
          } satisfies Ledger),
        );
      },
      onProgress: (progress) => {
        seen.received = progress.bytesDone;
        onProgress(progress.bytesDone);
      },
    });

    const settled = download.then(
      () => undefined,
      (cause: unknown) => {
        seen.failure = messageOf(cause);
      },
    );

    this.running = { controller, settled };

    const deadline = Date.now() + START_TIMEOUT_MS;

    while (seen.received === 0 && seen.failure === undefined && Date.now() < deadline) {
      await wait(100);
    }

    requireCheck(seen.failure === undefined, `The download failed: ${seen.failure}`);
    requireCheck(seen.received > 0, "No bytes arrived in time.");
    requireCheck(seen.stored !== undefined, "No resume data arrived before the bytes.");
    await seen.stored;
    this.details = [`started in process ${PickerTestHooks.nativeProcess.pid}`];

    return "an4 start: ok";
  }

  async resumeAfterKill(onProgress: (bytesDone: number) => void): Promise<string> {
    const ledger = await readLedger();
    requireCheck(ledger !== undefined, "No download was started in an earlier process.");

    requireCheck(
      PickerTestHooks.nativeProcess.id !== ledger.process,
      "The process that started the download is still running.",
    );

    const counts: Array<number> = [];

    const file = await Network.resumeDownload(ledger.resumeData, {
      onProgress: (progress) => {
        counts.push(progress.bytesDone);
        onProgress(progress.bytesDone);
      },
    });

    const requests = await servedRequests();
    const range = requests.at(-1)?.headers.range ?? "none";
    const kept = Number(/^bytes=(\d+)-$/.exec(range)?.[1] ?? 0);

    this.details = [
      `an4 requests: ${requests.length}, last range: ${range}`,
      `an4 first progress: ${counts[0] ?? "none"}`,
      `an4 file size: ${file.size ?? "missing"}`,
    ];

    requireCheck(requests.length === 2, "The download was not resumed with one request.");
    requireCheck(kept > 0, "The resume did not ask for the rest of the file.");
    requireCheck(requests.at(-1)?.status === 206, "The server did not send the rest of the file.");
    requireCheck(file.size === resumeAfterKillFixture.size, "The file is not complete.");

    return "an4 after kill: ok";
  }

  async cleanup(): Promise<string> {
    await this.removeRun();
    this.details = [];

    return "an4 cleanup: ok";
  }

  // A run that waits for its kill keeps its ledger and partial file.
  async cleanupUnlessStarted(): Promise<void> {
    if ((await readLedger()) === undefined) {
      await this.removeRun();
    }
  }

  private async removeRun(): Promise<void> {
    this.running?.controller.abort();
    await this.running?.settled;
    this.running = undefined;
    const ledger = await readLedger();

    if (ledger !== undefined) {
      await Network.discardResumeData(ledger.resumeData);
    }

    await destination().remove({ idempotent: true });
    await ledgerFile().remove({ idempotent: true });
  }
}
