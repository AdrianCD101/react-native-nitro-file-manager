import { AppState, Dimensions } from "react-native";
import type { DisplayMetrics } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

// AS-22 host lifecycle, Android subset. Requests are not awaited, so the chooser stays up while
// the flow rotates or presses Home; settlements arrive through `subscribe`.

export type LifecycleScenario =
  | "share-rotate"
  | "share-home"
  | "open-rotate-handoff"
  | "share-followup";

export type LifecycleRecord = {
  scenario: LifecycleScenario;
  entry: number;
  result: string;
  activity: string;
  settlements: number;
  lateProgressEvents: number;
  hostLeftActive: boolean;
  // Proves the configuration change reached the host.
  landscapeSeen: boolean;
  activeAtSettlement: boolean;
  presentationHeldAfter: boolean;
  sourceIntact: boolean;
};

export type PresentationRecheck = { entry: number; held: boolean };

export type LifecycleTotals = { requests: number; settlements: number };

const HTML_TEXT =
  "<!doctype html><title>Lifecycle</title><h1>AS-22 owned lifecycle chooser 20260923</h1>";

export const LIFECYCLE_FIXTURE = {
  name: "lifecycle.html",
  text: HTML_TEXT,
  // ASCII only, so byte length equals string length; checked against File.size after writing.
  size: HTML_TEXT.length,
} as const;

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}lifecycle/`);
}

function fixtureFile(): File {
  return FileSystem.file(`${fixtureDirectory().uri}${LIFECYCLE_FIXTURE.name}`);
}

function codeOf(cause: unknown): string {
  return cause instanceof FileSystemError ? cause.code : messageOf(cause);
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

const isLandscape = () => {
  const { width, height } = Dimensions.get("window");

  return width > height;
};

const emptyRecord = (scenario: LifecycleScenario, entry: number): LifecycleRecord => ({
  scenario,
  entry,
  result: "presenting…",
  activity: "none",
  settlements: 0,
  lateProgressEvents: 0,
  hostLeftActive: false,
  landscapeSeen: false,
  activeAtSettlement: false,
  presentationHeldAfter: true,
  sourceIntact: false,
});

// Settlement is applied out of band through `subscribe`.
export class SharingLifecycleChecks {
  private entries = new Map<LifecycleScenario, number>();
  private records: Array<LifecycleRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];
  private pending = new Set<string>();
  private settled = new Set<string>();
  private listeners = new Set<() => void>();
  private preparedHash: string | undefined;

  constructor() {
    // Module-lifetime listeners: they only touch records that are still pending.
    AppState.addEventListener("change", (state) => {
      if (state === "active") {
        return;
      }

      this.markPending({ hostLeftActive: true });
    });
    Dimensions.addEventListener("change", ({ window }: { window: DisplayMetrics }) => {
      if (window.width > window.height) {
        this.markPending({ landscapeSeen: true });
      }
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<LifecycleRecord> {
    return this.records;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  hasPending(): boolean {
    return this.pending.size > 0;
  }

  totals(): LifecycleTotals {
    return {
      requests: this.records.length,
      settlements: this.records.reduce((sum, r) => sum + r.settlements, 0),
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private find(scenario: LifecycleScenario, entry: number): LifecycleRecord | undefined {
    return this.records.find((r) => r.scenario === scenario && r.entry === entry);
  }

  private upsert(scenario: LifecycleScenario, entry: number, patch: Partial<LifecycleRecord>) {
    const index = this.records.findIndex((r) => r.scenario === scenario && r.entry === entry);
    const base = index === -1 ? emptyRecord(scenario, entry) : this.records[index];
    const updated: LifecycleRecord = { ...base, ...patch };
    const rest = index === -1 ? this.records : this.records.filter((_, i) => i !== index);
    this.records = [updated, ...rest];
    this.emit();
  }

  private markPending(patch: Partial<LifecycleRecord>) {
    for (const key of this.pending) {
      // SAFETY: start() builds every pending key as `${scenario}:${entry}`, and no scenario name
      // contains a colon, so the split is a scenario and an entry number.
      const [scenario, entry] = key.split(":") as [LifecycleScenario, string];
      this.upsert(scenario, Number(entry), patch);
    }
  }

  private nextEntry(scenario: LifecycleScenario): number {
    const entry = (this.entries.get(scenario) ?? 0) + 1;
    this.entries.set(scenario, entry);

    return entry;
  }

  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();
    await file.writeText(LIFECYCLE_FIXTURE.text);
    const ok = file.exists && file.size === LIFECYCLE_FIXTURE.size;
    this.preparedHash = await file.hash("sha256");

    return [
      `lifecycle fixture ready: ${String(ok)}`,
      `lifecycle size: ${String(file.size)} type: ${file.type ?? "undefined"}`,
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

  private start(scenario: LifecycleScenario, kind: "share" | "open"): void {
    const entry = this.nextEntry(scenario);
    const key = `${scenario}:${entry}`;
    this.upsert(scenario, entry, { landscapeSeen: isLandscape() });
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

    const settle = async (patch: Partial<LifecycleRecord>) => {
      // Mark settled first so a late progress event is counted even while the checks below run.
      this.settled.add(key);
      this.pending.delete(key);
      const activeAtSettlement = AppState.currentState === "active";
      const settlements = (this.find(scenario, entry)?.settlements ?? 0) + 1;
      this.upsert(scenario, entry, { ...patch, settlements, activeAtSettlement });
      this.upsert(scenario, entry, {
        presentationHeldAfter: await presentationHeld(),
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

  runShareRotate(): void {
    this.start("share-rotate", "share");
  }

  runShareHome(): void {
    this.start("share-home", "share");
  }

  runOpenRotateHandoff(): void {
    this.start("open-rotate-handoff", "open");
  }

  runFollowupShare(): void {
    this.start("share-followup", "share");
  }

  async recheckPresentation(): Promise<PresentationRecheck> {
    const held = await presentationHeld();
    const recheck = { entry: this.rechecks.length + 1, held };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  async cleanup(): Promise<Array<string>> {
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });
    this.preparedHash = undefined;

    return [`lifecycle cleanup done: ${String(!directory.exists)}`];
  }
}

export const lifecycleChecks = new SharingLifecycleChecks();
