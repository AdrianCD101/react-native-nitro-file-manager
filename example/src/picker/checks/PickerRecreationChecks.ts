import { AppState, PixelRatio } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import { wait } from "../../driverSupport";

// AP-20 host recreation, Android: DocumentsUI is up while a `font_scale` change recreates the
// host. The JS runtime survives, so records live in this module and count screen unmounts.

export type RecreationScenario = "select" | "dismiss" | "abort" | "later";

export type PickRecord = {
  scenario: RecreationScenario;
  entry: number;
  result: string;
  settlements: number;
  bytes: string;
  unmountsWhilePending: number;
  fontScaleAtStart: string;
  fontScaleAtSettlement: string;
  presentations: number;
  abortNotes: string;
  gateHeldAfter: boolean;
};

const TEXT = "AP-20 recreation fixture\n";

const SIZE = TEXT.length;

// Independently computed: printf 'AP-20 recreation fixture\n' | shasum -a 256
const HASH = "f17ca809873ac00bee03ca93ed974bc98bfb38097cbbd571e99aa8493e8c1928";

export const AP20_NAME = "ap20-report.txt";

const RECREATED: ReadonlySet<RecreationScenario> = new Set(["select", "dismiss"]);

const EXPECTED_RESULT: Record<RecreationScenario, string> = {
  select: "picked",
  dismiss: "dismissed",
  abort: "cancelled",
  later: "picked",
};

// A hold that outlives the flow's chooser navigation; running out is a failure, not evidence.
const HOLD_TIMEOUT_MS = 3 * 60 * 1000;

const fontScale = () => String(PixelRatio.getFontScale());

function sourceDirectory() {
  return FileSystem.directory(`${FileSystem.cacheDirectory}harness-saf/ap20-qa/`);
}

function codeOf(cause: unknown): string {
  if (cause instanceof FileSystemError) {
    return cause.code;
  }

  return cause instanceof Error ? cause.message : String(cause);
}

async function gateHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

async function gateReleased(): Promise<boolean> {
  const deadline = Date.now() + 3000;

  while (await gateHeld()) {
    if (Date.now() >= deadline) {
      return true;
    }

    await wait(100);
  }

  return false;
}

async function bytesOf(file: File): Promise<string> {
  try {
    const ok =
      file.size === SIZE && (await file.text()) === TEXT && (await file.hash("sha256")) === HASH;

    return ok ? "match" : "mismatch";
  } catch (cause) {
    return `unreadable: ${codeOf(cause)}`;
  }
}

const emptyRecord = (scenario: RecreationScenario, entry: number): PickRecord => ({
  scenario,
  entry,
  result: "picking…",
  settlements: 0,
  bytes: "pending",
  unmountsWhilePending: 0,
  fontScaleAtStart: fontScale(),
  fontScaleAtSettlement: "pending",
  presentations: 0,
  abortNotes: scenario === "abort" ? "pending" : "n/a",
  gateHeldAfter: true,
});

export function summaryOf(record: PickRecord): string {
  if (record.settlements === 0) {
    return "pending";
  }

  const recreated = RECREATED.has(record.scenario);
  const picked = EXPECTED_RESULT[record.scenario] === "picked";

  const failed = [
    record.result === EXPECTED_RESULT[record.scenario] ? undefined : "result",
    record.settlements === 1 ? undefined : "settlements",
    record.bytes === (picked ? "match" : "n/a") ? undefined : "bytes",
    record.unmountsWhilePending === (recreated ? 1 : 0) ? undefined : "host remounts",
    recreated === (record.fontScaleAtStart !== record.fontScaleAtSettlement)
      ? undefined
      : "font scale",
    record.presentations === 1 ? undefined : "presentations",
    record.scenario !== "abort" || record.abortNotes === "held, cancelled, released"
      ? undefined
      : "abort",
    record.gateHeldAfter ? "gate" : undefined,
  ].filter((field) => field !== undefined);

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

// Settlement is applied out of band; state outlives the screen.
export class PickerRecreationChecks {
  private entries = new Map<RecreationScenario, number>();
  private records: Array<PickRecord> = [];
  private pending = new Set<string>();
  private listeners = new Set<() => void>();
  private mounts = 0;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<PickRecord> {
    return this.records;
  }

  hasPending(): boolean {
    return this.pending.size > 0;
  }

  screenMounted(): void {
    this.mounts += 1;
    this.emit();
  }

  mountLine(): string {
    return `ap20 screen mounts: ${this.mounts}`;
  }

  // Requests pending now were pending when the host root was torn down.
  screenUnmounted(): void {
    for (const key of this.pending) {
      // SAFETY: start() builds every pending key as `${scenario}:${entry}`.
      const [scenario, entry] = key.split(":") as [RecreationScenario, string];
      const record = this.find(scenario, Number(entry));
      this.upsert(scenario, Number(entry), {
        unmountsWhilePending: (record?.unmountsWhilePending ?? 0) + 1,
      });
    }
  }

  // Settled records stay pending until the host teardown or release is seen.
  summaryFor(record: PickRecord): string {
    return this.pending.has(`${record.scenario}:${record.entry}`) ? "pending" : summaryOf(record);
  }

  summaryAll(working: boolean): string {
    if (working || this.pending.size > 0) {
      return "pending";
    }

    if (this.records.length === 0) {
      return "none";
    }

    return this.records.every((record) => summaryOf(record) === "ok") ? "ok" : "fail";
  }

  latestLine(): string {
    const newest = this.records[0];

    return newest === undefined
      ? "ap20 latest: none"
      : `ap20 latest: ${newest.scenario}/${newest.entry} ${this.summaryFor(newest)}`;
  }

  totalsLine(): string {
    const settlements = this.records.reduce((sum, record) => sum + record.settlements, 0);

    return `ap20 requests: ${this.records.length} settlements: ${settlements}`;
  }

  holdLine(): string {
    return `ap20 hold: ${PickerTestHooks.pickHoldStatus.state}`;
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private find(scenario: RecreationScenario, entry: number): PickRecord | undefined {
    return this.records.find((r) => r.scenario === scenario && r.entry === entry);
  }

  private upsert(scenario: RecreationScenario, entry: number, patch: Partial<PickRecord>) {
    const index = this.records.findIndex((r) => r.scenario === scenario && r.entry === entry);
    const base = index === -1 ? emptyRecord(scenario, entry) : this.records[index];
    const updated: PickRecord = { ...base, ...patch };
    this.records =
      index === -1
        ? [updated, ...this.records]
        : this.records.map((record, i) => (i === index ? updated : record));
    this.emit();
  }

  private nextEntry(scenario: RecreationScenario): number {
    const entry = (this.entries.get(scenario) ?? 0) + 1;
    this.entries.set(scenario, entry);

    return entry;
  }

  async prepare(): Promise<Array<string>> {
    const directory = sourceDirectory();

    if (!directory.exists) {
      directory.create({ intermediates: true });
    }

    const file = FileSystem.file(`${directory.uri}${AP20_NAME}`);
    await file.writeText(TEXT);
    const ok = file.size === SIZE && (await file.hash("sha256")) === HASH;

    return [`ap20 fixture ready: ${String(ok)}`, `ap20 fixture size: ${String(SIZE)}`];
  }

  private start(scenario: RecreationScenario): void {
    const entry = this.nextEntry(scenario);
    const key = `${scenario}:${entry}`;
    const presentationsBefore = PickerTestHooks.presentationsStarted;
    this.upsert(scenario, entry, {});
    this.pending.add(key);
    const controller = new AbortController();

    const settle = async (patch: Partial<PickRecord>) => {
      const settlements = (this.find(scenario, entry)?.settlements ?? 0) + 1;
      this.upsert(scenario, entry, {
        ...patch,
        settlements,
        presentations: PickerTestHooks.presentationsStarted - presentationsBefore,
      });
      // A stopped host relaunches only when the chooser returns, so wait to see the teardown.
      await this.untilRecreated(scenario, entry);
      this.upsert(scenario, entry, { fontScaleAtSettlement: fontScale() });

      if (scenario === "abort") {
        return;
      }

      this.upsert(scenario, entry, { gateHeldAfter: await gateReleased() });
      this.pending.delete(key);
      this.emit();
    };

    if (scenario === "abort") {
      PickerTestHooks.holdNextPick("dismissal", HOLD_TIMEOUT_MS);
    }

    const request = Picker.pickFile({ mode: "open", signal: controller.signal });

    if (scenario === "abort") {
      void this.abortWhenHeld(scenario, entry, controller);
    }

    request.then(
      async (file) => {
        const bytes = file === undefined ? "n/a" : await bytesOf(file);
        await settle({ result: file === undefined ? "dismissed" : "picked", bytes });
      },
      async (cause: unknown) => {
        await settle({
          result: codeOf(cause) === "cancelled" ? "cancelled" : `rejected: ${codeOf(cause)}`,
          bytes: "n/a",
        });
      },
    );
  }

  private async untilRecreated(scenario: RecreationScenario, entry: number) {
    if (!RECREATED.has(scenario)) {
      return;
    }

    const deadline = Date.now() + 8000;

    while (Date.now() < deadline) {
      const record = this.find(scenario, entry);

      if (
        record !== undefined &&
        record.unmountsWhilePending > 0 &&
        fontScale() !== record.fontScaleAtStart
      ) {
        return;
      }

      await wait(100);
    }
  }

  private async abortWhenHeld(
    scenario: RecreationScenario,
    entry: number,
    controller: AbortController,
  ) {
    try {
      const status = await PickerTestHooks.awaitPickHold(HOLD_TIMEOUT_MS);
      controller.abort();
      // The abort rejects the request while the worker stays parked; wait for that settlement.
      const deadline = Date.now() + 5000;

      while (this.find(scenario, entry)?.settlements === 0 && Date.now() < deadline) {
        await wait(50);
      }

      const parked = PickerTestHooks.pickHoldStatus.state === "held";
      PickerTestHooks.releasePickHold();
      const heldAfterRelease = await gateReleased();
      const cancelled = this.find(scenario, entry)?.result === "cancelled";

      this.upsert(scenario, entry, {
        gateHeldAfter: heldAfterRelease,
        abortNotes:
          status.state === "held" && parked && cancelled && !heldAfterRelease
            ? "held, cancelled, released"
            : `hold ${status.state}, parked ${String(parked)}, cancelled ${String(cancelled)}`,
      });
    } catch (cause) {
      this.upsert(scenario, entry, { abortNotes: `error: ${codeOf(cause)}` });
    } finally {
      this.pending.delete(`${scenario}:${entry}`);
      this.emit();
    }
  }

  runSelect(): void {
    this.start("select");
  }

  runDismiss(): void {
    this.start("dismiss");
  }

  runAbort(): void {
    this.start("abort");
  }

  runLater(): void {
    this.start("later");
  }

  appState(): string {
    return AppState.currentState ?? "unknown";
  }

  async cleanup(): Promise<Array<string>> {
    if (this.pending.size > 0) {
      return ["ap20 cleanup: skipped, a request is pending"];
    }

    await sourceDirectory().remove({ idempotent: true });

    return [`ap20 cleanup done: ${String(!sourceDirectory().exists)}`];
  }
}

export const recreationPickChecks = new PickerRecreationChecks();
