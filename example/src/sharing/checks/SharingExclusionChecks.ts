import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

// AS-4/AS-13/AS-21: the shared presentation gate (ADR 0002) allows one native UI at a time. The
// first call is not awaited, so the competitor fires while it is presented.

export type ExclusionScenario =
  | "share-share"
  | "share-picker"
  | "picker-share"
  | "open-share"
  | "open-open"
  | "open-picker"
  | "picker-open";

export type ExclusionRecord = {
  scenario: ExclusionScenario;
  entry: number;
  competitorResult: string;
  competitorSettlements: number;
  presentationHeldAfterCompetitor: boolean;
  firstResult: string;
  firstSettlements: number;
  presentationHeldAfterFirst: boolean;
};

export type PresentationRecheck = { entry: number; held: boolean };

const HTML_TEXT =
  "<!doctype html><title>Exclusion</title><h1>AS-4 / AS-13 owned HTML chooser 20260922</h1>";

export const EXCLUSION_FIXTURE = {
  name: "exclusion.html",
  text: HTML_TEXT,
  // ASCII only, so byte length equals string length; checked against File.size after writing.
  size: HTML_TEXT.length,
} as const;

const PRESENTATION_DELAY_MS = 600;

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}exclusion/`);
}

function fixtureFile(): File {
  return FileSystem.file(`${fixtureDirectory().uri}${EXCLUSION_FIXTURE.name}`);
}

function codeOf(cause: unknown): string {
  return cause instanceof FileSystemError ? cause.code : messageOf(cause);
}

function describeShareResult(result: ShareResult): string {
  return result.outcome === "dismissed"
    ? "dismissed"
    : `handed-off:${result.activity ?? "unknown"}`;
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

// Android pauses JS timers while another Activity is in front, so a plain delay would fire only
// after dismissal; the host leaving `active` still arrives while paused.
function untilFirstUiCoversHost(): Promise<void> {
  return new Promise<void>((resolve) => {
    let done = false;

    const finish = () => {
      if (done) {
        return;
      }

      done = true;
      subscription.remove();
      resolve();
    };

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        finish();
      }
    });

    if (AppState.currentState !== "active") {
      finish();
    }

    void wait(PRESENTATION_DELAY_MS).then(finish);
  });
}

// iOS keeps the fixed delay its qualified flow was recorded with.
const beforeCompetitor = (): Promise<void> =>
  Platform.OS === "android" ? untilFirstUiCoversHost() : wait(PRESENTATION_DELAY_MS);

const emptyRecord = (scenario: ExclusionScenario, entry: number): ExclusionRecord => ({
  scenario,
  entry,
  competitorResult: "not settled",
  competitorSettlements: 0,
  presentationHeldAfterCompetitor: true,
  firstResult: "not settled",
  firstSettlements: 0,
  presentationHeldAfterFirst: true,
});

const openFixture = async (): Promise<string> =>
  describeShareResult(await Sharing.openWith(fixtureFile()));

const shareFixture = async (): Promise<string> =>
  describeShareResult(await Sharing.share(fixtureFile(), {}));

const pickFiles = async (): Promise<string> =>
  `resolved: ${String((await Picker.pickFiles({ mode: "open" })).length)} files`;

// The screen serializes presses; a first UI's late settlement arrives through `subscribe`.
export class SharingExclusionChecks {
  private entries = new Map<ExclusionScenario, number>();
  private records: Array<ExclusionRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];
  private pending = new Set<string>();
  private listeners = new Set<() => void>();
  private preparedHash: string | undefined;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<ExclusionRecord> {
    return this.records;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  hasPending(): boolean {
    return this.pending.size > 0;
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private upsert(scenario: ExclusionScenario, entry: number, patch: Partial<ExclusionRecord>) {
    const index = this.records.findIndex((r) => r.scenario === scenario && r.entry === entry);
    const base = index === -1 ? emptyRecord(scenario, entry) : this.records[index];
    const updated: ExclusionRecord = { ...base, ...patch };
    const rest = index === -1 ? this.records : this.records.filter((_, i) => i !== index);
    this.records = [updated, ...rest];
    this.emit();
  }

  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();
    await file.writeText(EXCLUSION_FIXTURE.text);
    const ok = file.exists && file.size === EXCLUSION_FIXTURE.size;
    this.preparedHash = await file.hash("sha256");

    return [
      `exclusion fixture ready: ${String(ok)}`,
      `exclusion size: ${String(file.size)} type: ${file.type ?? "undefined"}`,
    ];
  }

  private async settleFirstShare(scenario: ExclusionScenario, entry: number): Promise<void> {
    const key = `${scenario}:${entry}`;
    this.pending.add(key);

    try {
      const outcome = await Sharing.share(fixtureFile(), {});

      this.upsert(scenario, entry, {
        firstResult: describeShareResult(outcome),
        firstSettlements: 1,
        presentationHeldAfterFirst: await presentationHeld(),
      });
    } catch (error) {
      this.upsert(scenario, entry, {
        firstResult: `rejected: ${codeOf(error)}`,
        firstSettlements: 1,
        presentationHeldAfterFirst: await presentationHeld(),
      });
    } finally {
      this.pending.delete(key);
    }
  }

  private async settleFirstPicker(scenario: ExclusionScenario, entry: number): Promise<void> {
    const key = `${scenario}:${entry}`;
    this.pending.add(key);

    try {
      const files = await Picker.pickFiles({ mode: "open" });

      this.upsert(scenario, entry, {
        firstResult: `resolved: ${String(files.length)} files`,
        firstSettlements: 1,
        presentationHeldAfterFirst: await presentationHeld(),
      });
    } catch (error) {
      this.upsert(scenario, entry, {
        firstResult: `rejected: ${codeOf(error)}`,
        firstSettlements: 1,
        presentationHeldAfterFirst: await presentationHeld(),
      });
    } finally {
      this.pending.delete(key);
    }
  }

  private async settleFirst(
    scenario: ExclusionScenario,
    entry: number,
    first: () => Promise<string>,
  ): Promise<void> {
    const key = `${scenario}:${entry}`;
    this.pending.add(key);
    let firstResult: string;

    try {
      firstResult = await first();
    } catch (error) {
      firstResult = `rejected: ${codeOf(error)}`;
    }

    try {
      this.upsert(scenario, entry, {
        firstResult,
        firstSettlements: 1,
        presentationHeldAfterFirst: await presentationHeld(),
      });
    } finally {
      this.pending.delete(key);
    }
  }

  private async runCompeting(
    scenario: ExclusionScenario,
    first: () => Promise<string>,
    competitor: () => Promise<string>,
  ): Promise<void> {
    const entry = this.nextEntry(scenario);
    this.upsert(scenario, entry, { firstResult: "presenting…" });

    void this.settleFirst(scenario, entry, first);
    await beforeCompetitor();

    let competitorResult: string;

    try {
      competitorResult = `unexpected: ${await competitor()}`;
    } catch (error) {
      competitorResult = `rejected: ${codeOf(error)}`;
    }

    this.upsert(scenario, entry, {
      competitorResult,
      competitorSettlements: 1,
      presentationHeldAfterCompetitor: await presentationHeld(),
    });
  }

  runOpenShare(): Promise<void> {
    return this.runCompeting("open-share", openFixture, shareFixture);
  }

  runOpenOpen(): Promise<void> {
    return this.runCompeting("open-open", openFixture, openFixture);
  }

  runOpenPicker(): Promise<void> {
    return this.runCompeting("open-picker", openFixture, pickFiles);
  }

  runPickerOpen(): Promise<void> {
    return this.runCompeting("picker-open", pickFiles, openFixture);
  }

  private nextEntry(scenario: ExclusionScenario): number {
    const entry = (this.entries.get(scenario) ?? 0) + 1;
    this.entries.set(scenario, entry);

    return entry;
  }

  async runShareShare(): Promise<void> {
    const scenario: ExclusionScenario = "share-share";
    const entry = this.nextEntry(scenario);
    this.upsert(scenario, entry, { firstResult: "presenting…" });

    void this.settleFirstShare(scenario, entry);
    await beforeCompetitor();

    let competitorResult: string;

    try {
      const outcome = await Sharing.share(fixtureFile(), {});
      competitorResult = `unexpected: ${describeShareResult(outcome)}`;
    } catch (error) {
      competitorResult = `rejected: ${codeOf(error)}`;
    }

    this.upsert(scenario, entry, {
      competitorResult,
      competitorSettlements: 1,
      presentationHeldAfterCompetitor: await presentationHeld(),
    });
  }

  async runSharePicker(): Promise<void> {
    const scenario: ExclusionScenario = "share-picker";
    const entry = this.nextEntry(scenario);
    this.upsert(scenario, entry, { firstResult: "presenting…" });

    void this.settleFirstShare(scenario, entry);
    await beforeCompetitor();

    let competitorResult: string;

    try {
      const files = await Picker.pickFiles({ mode: "open" });
      competitorResult = `unexpected: resolved ${String(files.length)} files`;
    } catch (error) {
      competitorResult = `rejected: ${codeOf(error)}`;
    }

    this.upsert(scenario, entry, {
      competitorResult,
      competitorSettlements: 1,
      presentationHeldAfterCompetitor: await presentationHeld(),
    });
  }

  async runPickerShare(): Promise<void> {
    const scenario: ExclusionScenario = "picker-share";
    const entry = this.nextEntry(scenario);
    this.upsert(scenario, entry, { firstResult: "presenting…" });

    void this.settleFirstPicker(scenario, entry);
    await beforeCompetitor();

    let competitorResult: string;

    try {
      const outcome = await Sharing.share(fixtureFile(), {});
      competitorResult = `unexpected: ${describeShareResult(outcome)}`;
    } catch (error) {
      competitorResult = `rejected: ${codeOf(error)}`;
    }

    this.upsert(scenario, entry, {
      competitorResult,
      competitorSettlements: 1,
      presentationHeldAfterCompetitor: await presentationHeld(),
    });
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

    return [`exclusion cleanup done: ${String(!directory.exists)}`];
  }
}

export const exclusionChecks = new SharingExclusionChecks();
