import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/**
 * AS-4 / AS-13 exclusion driver: the shared presentation gate (docs/adr/0002)
 * allows only one native chooser/sheet at a time.
 *
 * - **share-share** (AS-4): share the owned fixture, then while that sheet is presented, share it
 *   again. The competitor must reject `invalidArgument`; the first sheet stays usable and is
 *   dismissed by the driver screen/flow with Back.
 * - **share-picker** (AS-13, direction 1): share the fixture, then while the sheet is presented,
 *   invoke `Picker.pickFiles`. Same competitor rejection; the share sheet is dismissed with Back.
 * - **picker-share** (AS-13, direction 2): invoke `Picker.pickFiles` (DocumentsUI), then while it
 *   is presented, share the fixture. Same competitor rejection; DocumentsUI is dismissed with
 *   Back.
 *
 * - **open-share**, **open-open**, **open-picker**, **picker-open** (AS-21, shared presentation
 *   ownership): the same pattern with `Sharing.open` of the owned fixture as the first UI or as
 *   the competitor. Each later scenario's first UI presenting normally after the previous one was
 *   dismissed is the "dismissal followed by a successful new presentation" evidence.
 *
 * The first call in every scenario is fired without `await`, so the competitor can be fired while
 * it is still presented. Its final settlement (after the driver screen/flow dismisses the UI with
 * Back) arrives later and updates the same record through `subscribe`.
 *
 * The owned `cache/exclusion/exclusion.html` fixture is idempotently (re)written on mount.
 */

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
  /** `rejected: invalidArgument` (expected), or `unexpected: <outcome>` if it was not rejected. */
  competitorResult: string;
  competitorSettlements: number;
  /** Presentation gate reading taken right after the competitor settled. */
  presentationHeldAfterCompetitor: boolean;
  /** `presenting…` until the first UI is dismissed/handed off, then its final outcome. */
  firstResult: string;
  firstSettlements: number;
  /** Presentation gate reading taken right after the first UI settled (post Back dismissal). */
  presentationHeldAfterFirst: boolean;
};

export type PresentationRecheck = { entry: number; held: boolean };

const HTML_TEXT =
  "<!doctype html><title>Exclusion</title><h1>AS-4 / AS-13 owned HTML chooser 20260922</h1>";

export const EXCLUSION_FIXTURE = {
  name: "exclusion.html",
  text: HTML_TEXT,
  // ASCII only, so byte length equals string length; verified against the on-device File.size
  // after writing, not asserted as a separate hardcoded constant.
  size: HTML_TEXT.length,
} as const;

const PRESENTATION_DELAY_MS = 600;

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}exclusion/`);
}

function fixtureFile(): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${EXCLUSION_FIXTURE.name}`);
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

/**
 * Waits until the first request's native UI has actually covered the host, or the ordinary
 * delay has passed, whichever comes first. Android only: React Native pauses JS timers while
 * another Activity (the system chooser, DocumentsUI) is in front, so a plain 600 ms delay
 * fires only after that UI is dismissed and the competitor would race the teardown instead of
 * meeting the presented UI. The host leaving `active` is event-driven and still arrives while
 * paused. If nothing covers the host, timers keep running and the delay applies as on iOS.
 */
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

/** The competitor's wait. iOS keeps the original fixed delay its qualified flow was recorded
 * with; Android waits for the first UI to cover the host (see `untilFirstUiCoversHost`). */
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
  describeShareResult(await Sharing.open(fixtureFile()));

const shareFixture = async (): Promise<string> =>
  describeShareResult(await Sharing.share(fixtureFile(), {}));

const pickFiles = async (): Promise<string> =>
  `resolved: ${String((await Picker.pickFiles({ mode: "open" })).length)} files`;

/** Example-only driver. The surrounding screen serializes button presses; the delayed first-UI
 * settlement is applied out of band through `subscribe`. */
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

  /** True while a scenario's first UI has not settled yet (still presented, awaiting dismissal). */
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

  /** Idempotent: (re)writes the owned fixture and records its hash. */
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

  /** AS-21: first UI and competitor as plain calls that describe their own settlement. */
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

  /** AS-21: open the fixture, then (while the open-in UI is presented) a competing share. */
  runOpenShare(): Promise<void> {
    return this.runCompeting("open-share", openFixture, shareFixture);
  }

  /** AS-21: open the fixture, then (while presented) a second open of the same fixture. */
  runOpenOpen(): Promise<void> {
    return this.runCompeting("open-open", openFixture, openFixture);
  }

  /** AS-21: open the fixture, then (while presented) a competing Picker.pickFiles. */
  runOpenPicker(): Promise<void> {
    return this.runCompeting("open-picker", openFixture, pickFiles);
  }

  /** AS-21: Picker.pickFiles, then (while the picker is presented) a competing open. */
  runPickerOpen(): Promise<void> {
    return this.runCompeting("picker-open", pickFiles, openFixture);
  }

  private nextEntry(scenario: ExclusionScenario): number {
    const entry = (this.entries.get(scenario) ?? 0) + 1;
    this.entries.set(scenario, entry);

    return entry;
  }

  /** AS-4: share, then (while presented) a competing share. Returns once the competitor settles;
   * the first sheet's own settlement (after Back) arrives later through `subscribe`. */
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

  /** AS-13 direction 1: share, then (while presented) a competing Picker.pickFiles. */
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

  /** AS-13 direction 2: Picker.pickFiles (DocumentsUI), then (while presented) a competing share. */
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

  /** Read the presentation gate again, independent of any scenario's own post-settlement read. */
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

    return [`exclusion cleanup done: ${String(!directory.exists)}`];
  }
}

export const exclusionChecks = new SharingExclusionChecks();
