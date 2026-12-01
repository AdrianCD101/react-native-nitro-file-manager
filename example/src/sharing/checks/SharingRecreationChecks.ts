import { AppState, PixelRatio } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/**
 * SH13 / AS-22 Android host recreation driver.
 *
 * The flow recreates the host Activity while the chooser is presented (a host-side
 * `settings put system font_scale`, a local script step that also asserts the Activity's window
 * changed). Font scale is outside `MainActivity`'s `configChanges`, so the Activity is destroyed
 * and created again. The JS runtime survives and React remounts at Home, so every record lives
 * in this module (it outlives the screen) and counts the screen unmounts that happened while it
 * was pending: a record that read `1` was pending when the host root was torn down.
 *
 * - **share**: `Sharing.share`, fired unawaited; the flow recreates the host with the sheet up,
 *   then dismisses the sheet with Back. Expected: one `dismissed` settlement.
 * - **open**: `Sharing.openWith` of the fixture (two VIEW handlers, so the chooser always shows);
 *   the flow recreates the host, then picks HTML Viewer. Expected: one `handed-off` settlement
 *   and a viewer that reads the original.
 * - **followup**: a plain `Sharing.share` after the recreation. It must present and settle once
 *   on its own record: no lost source access, no stuck gate.
 *
 * Expected values are computed here from the contract, never read back from the library output.
 */

export type RecreationScenario = "share" | "open" | "followup";

export type RecreationRecord = {
  scenario: RecreationScenario;
  entry: number;
  result: string;
  activity: string;
  settlements: number;
  lateProgressEvents: number;
  /** Screen unmounts (host root torn down) while this request was pending. */
  unmountsWhilePending: number;
  /** `PixelRatio.getFontScale()` when the request started and when it settled. */
  fontScaleAtStart: string;
  fontScaleAtSettlement: string;
  presentationHeldAfter: boolean;
  sourceIntact: boolean;
};

export type GateRecheck = { entry: number; held: boolean };

const HTML_TEXT =
  "<!doctype html><title>Recreation</title><h1>SH13 owned recreation chooser 20260929</h1>";

export const RECREATION_FIXTURE = {
  name: "recreation.html",
  text: HTML_TEXT,
  // ASCII only, so byte length equals string length; checked against File.size after writing.
  size: HTML_TEXT.length,
} as const;

/** Scenarios the flow recreates the host under; the follow-up must see none. */
const RECREATED: ReadonlySet<RecreationScenario> = new Set(["share", "open"]);

const EXPECTED_RESULT: Record<RecreationScenario, string> = {
  share: "dismissed",
  open: "handed-off",
  followup: "dismissed",
};

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}recreation/`);
}

function fixtureFile(): File {
  return FileSystem.file(`${fixtureDirectory().uri}${RECREATION_FIXTURE.name}`);
}

function codeOf(cause: unknown): string {
  if (cause instanceof FileSystemError) {
    return cause.code;
  }

  return messageOf(cause);
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

/** A handoff settles before the host regains focus, so poll the gate with a bound. */
async function presentationReleased(): Promise<boolean> {
  const deadline = Date.now() + 3000;

  while (await presentationHeld()) {
    if (Date.now() >= deadline) {
      return true;
    }

    await wait(100);
  }

  return false;
}

const fontScale = () => String(PixelRatio.getFontScale());

const emptyRecord = (scenario: RecreationScenario, entry: number): RecreationRecord => ({
  scenario,
  entry,
  result: "presenting…",
  activity: "none",
  settlements: 0,
  lateProgressEvents: 0,
  unmountsWhilePending: 0,
  fontScaleAtStart: fontScale(),
  fontScaleAtSettlement: "pending",
  presentationHeldAfter: true,
  sourceIntact: false,
});

/** `ok` when every field equals its expected value, else `fail: <fields>` in a stable order. */
export function summaryOf(record: RecreationRecord): string {
  if (record.settlements === 0) {
    return "pending";
  }

  const recreated = RECREATED.has(record.scenario);

  const failed = [
    record.result === EXPECTED_RESULT[record.scenario] ? undefined : "result",
    record.settlements === 1 ? undefined : "settlements",
    record.lateProgressEvents === 0 ? undefined : "late progress",
    record.unmountsWhilePending === (recreated ? 1 : 0) ? undefined : "host remounts",
    recreated === (record.fontScaleAtStart !== record.fontScaleAtSettlement)
      ? undefined
      : "font scale",
    // A handoff settles while the recipient is in front, so the gate reads held until it returns.
    record.scenario === "open" || !record.presentationHeldAfter ? undefined : "gate",
    record.sourceIntact ? undefined : "source",
  ].filter((field) => field !== undefined);

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

/** Example-only driver. Settlement is applied out of band; state outlives the screen. */
export class SharingRecreationChecks {
  private entries = new Map<RecreationScenario, number>();
  private records: Array<RecreationRecord> = [];
  private rechecks: Array<GateRecheck> = [];
  private pending = new Set<string>();
  private settled = new Set<string>();
  private listeners = new Set<() => void>();
  private preparedHash: string | undefined;
  private mounts = 0;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<RecreationRecord> {
    return this.records;
  }

  getRechecks(): Array<GateRecheck> {
    return this.rechecks;
  }

  hasPending(): boolean {
    return this.pending.size > 0;
  }

  /** The screen mounted; counts every mount of the driver screen in this runtime. */
  screenMounted(): number {
    this.mounts += 1;
    this.emit();

    return this.mounts;
  }

  mountLine(): string {
    return `recreate screen mounts: ${this.mounts}`;
  }

  /** The screen unmounted. Requests pending now were pending when the host root went away. */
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

  summaryAll(working: boolean): string {
    if (working || this.pending.size > 0) {
      return "pending";
    }

    if (this.records.length === 0 && this.rechecks.length === 0) {
      return "none";
    }

    if (this.rechecks.some((recheck) => recheck.held)) {
      return "fail";
    }

    return this.records.every((record) => summaryOf(record) === "ok") ? "ok" : "fail";
  }

  /** `recreate latest: <scenario>/<n> <summary>` for the newest record, so a flow gates in the header. */
  latestLine(): string {
    const newest = this.records[0];

    return newest === undefined
      ? "recreate latest: none"
      : `recreate latest: ${newest.scenario}/${newest.entry} ${summaryOf(newest)}`;
  }

  totalsLine(): string {
    const settlements = this.records.reduce((sum, record) => sum + record.settlements, 0);

    return `recreate requests: ${this.records.length} settlements: ${settlements}`;
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private find(scenario: RecreationScenario, entry: number): RecreationRecord | undefined {
    return this.records.find((r) => r.scenario === scenario && r.entry === entry);
  }

  private upsert(scenario: RecreationScenario, entry: number, patch: Partial<RecreationRecord>) {
    const index = this.records.findIndex((r) => r.scenario === scenario && r.entry === entry);
    const base = index === -1 ? emptyRecord(scenario, entry) : this.records[index];
    const updated: RecreationRecord = { ...base, ...patch };
    // Newest first, but a record keeps its place once it exists (append at the top only).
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

  /** Idempotent: (re)writes the owned fixture and records its hash. */
  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();
    await file.writeText(RECREATION_FIXTURE.text);
    const ok = file.exists && file.size === RECREATION_FIXTURE.size;
    this.preparedHash = await file.hash("sha256");

    return [
      `recreate fixture ready: ${String(ok)}`,
      `recreate size: ${String(file.size)} type: ${file.type ?? "undefined"}`,
    ];
  }

  private async sourceIntact(): Promise<boolean> {
    try {
      const file = fixtureFile();

      return file.exists && (await file.hash("sha256")) === this.preparedHash;
    } catch {
      return false;
    }
  }

  /** Fires the request without awaiting it. */
  private start(scenario: RecreationScenario, kind: "share" | "open"): void {
    const entry = this.nextEntry(scenario);
    const key = `${scenario}:${entry}`;
    this.upsert(scenario, entry, {});
    this.pending.add(key);

    const onProgress = () => {
      if (!this.settled.has(key)) {
        return;
      }

      const record = this.find(scenario, entry);
      this.upsert(scenario, entry, { lateProgressEvents: (record?.lateProgressEvents ?? 0) + 1 });
    };

    const request: Promise<ShareResult> =
      kind === "share"
        ? Sharing.share(fixtureFile(), { onProgress })
        : Sharing.openWith(fixtureFile());

    const settle = async (patch: Partial<RecreationRecord>) => {
      // Mark settled first so a late progress event is counted even while the checks below run.
      this.settled.add(key);
      this.pending.delete(key);
      const settlements = (this.find(scenario, entry)?.settlements ?? 0) + 1;
      this.upsert(scenario, entry, {
        ...patch,
        settlements,
        fontScaleAtSettlement: fontScale(),
      });
      // An Open handoff keeps the gate held while the viewer is in front; the recheck covers it.
      const held = kind === "open" ? await presentationHeld() : await presentationReleased();
      this.upsert(scenario, entry, {
        presentationHeldAfter: held,
        sourceIntact: await this.sourceIntact(),
      });
    };

    request.then(
      (outcome) =>
        settle({
          result: outcome.outcome === "dismissed" ? "dismissed" : "handed-off",
          activity: outcome.activity ?? "none",
        }),
      (cause: unknown) => settle({ result: `rejected: ${codeOf(cause)}` }),
    );
  }

  runShare(): void {
    this.start("share", "share");
  }

  runOpen(): void {
    this.start("open", "open");
  }

  runFollowup(): void {
    this.start("followup", "share");
  }

  /** Read the gate again, once the host is back in front. */
  async recheckPresentation(): Promise<GateRecheck> {
    const held = await presentationReleased();
    const recheck = { entry: this.rechecks.length + 1, held };
    this.rechecks = [recheck, ...this.rechecks];
    this.emit();

    return recheck;
  }

  appState(): string {
    return AppState.currentState ?? "unknown";
  }

  /** Remove the owned fixture, unless a request is still pending on it. */
  async cleanup(): Promise<Array<string>> {
    if (this.pending.size > 0) {
      return ["recreate cleanup: skipped, a request is pending"];
    }

    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });
    this.preparedHash = undefined;

    return [`recreate cleanup done: ${String(!directory.exists)}`];
  }
}

export const recreationChecks = new SharingRecreationChecks();
