import { AppState, Dimensions } from "react-native";
import type { DisplayMetrics } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

/**
 * AS-22 host lifecycle driver, Android reachable subset.
 *
 * Every request is fired without `await`, so the system chooser stays presented while the flow
 * rotates the device or presses Home. The request's own settlement arrives later and updates its
 * record through `subscribe`.
 *
 * - **share-rotate**: `Sharing.share` of the owned fixture; the flow rotates to landscape and back
 *   while the share sheet is up, then dismisses it with Back.
 * - **share-home**: `Sharing.share`; the flow presses Home, brings the app back, then dismisses.
 * - **open-rotate-handoff**: `Sharing.openWith` of the same fixture (two installed VIEW handlers, so
 *   the chooser always shows); the flow rotates and back, then picks a viewer (handoff), then
 *   returns with Back.
 * - **share-followup**: a plain `Sharing.share` of the same source after each scenario. It must
 *   present and settle normally (source access intact, gate free) with its own record.
 *
 * Each record counts its own settlements, so a double settlement or a stale settlement landing
 * on the wrong request shows up as a count other than 1 or a result in the wrong row. It also
 * counts `onProgress` events that arrive after its settlement (late callbacks), notes whether
 * the host left `active` and whether the window turned landscape while the request was pending
 * (so the configuration change demonstrably reached the host), reads the presentation gate right
 * after settlement, and rehashes the source.
 *
 * The owned `cache/lifecycle/lifecycle.html` fixture is idempotently (re)written on mount and
 * removed on unmount.
 */

export type LifecycleScenario =
  | "share-rotate"
  | "share-home"
  | "open-rotate-handoff"
  | "share-followup";

export type LifecycleRecord = {
  scenario: LifecycleScenario;
  entry: number;
  /** `presenting…` until settled, then `dismissed`, `handed-off` or `rejected: <code>`. */
  result: string;
  /** The activity reported with a handoff, or `none`. */
  activity: string;
  settlements: number;
  /** `onProgress` events delivered after this request settled. */
  lateProgressEvents: number;
  /** `AppState` left `active` while this request was pending. */
  hostLeftActive: boolean;
  /** The window reported a landscape size while this request was pending. */
  landscapeSeen: boolean;
  /** `AppState` was `active` when the request settled. */
  activeAtSettlement: boolean;
  /** Presentation gate reading taken right after settlement. */
  presentationHeldAfter: boolean;
  /** The source still exists with its prepared sha256 after settlement. */
  sourceIntact: boolean;
};

export type PresentationRecheck = { entry: number; held: boolean };

/** Request and settlement counts across every record. */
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

/** Example-only driver. Settlement is applied out of band through `subscribe`. */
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

  /** `lifecycle requests: <n> settlements: <m>` across every record. */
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

  /** Idempotent: (re)writes the owned fixture and records its hash. */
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

  /** Fires the request without awaiting it and returns once its record exists. */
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

  /** Read the presentation gate again, independent of any request's own post-settlement read. */
  async recheckPresentation(): Promise<PresentationRecheck> {
    const held = await presentationHeld();
    const recheck = { entry: this.rechecks.length + 1, held };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  /** Remove the owned fixture folder. */
  async cleanup(): Promise<Array<string>> {
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });
    this.preparedHash = undefined;

    return [`lifecycle cleanup done: ${String(!directory.exists)}`];
  }
}

export const lifecycleChecks = new SharingLifecycleChecks();
