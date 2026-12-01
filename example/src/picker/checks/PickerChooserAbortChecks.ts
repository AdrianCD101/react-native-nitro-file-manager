import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import { wait } from "../../driverSupport";

const IOS = Platform.OS === "ios";

const NAME = "c2-report.txt";

const TEXT = "First report fixture\n";

const HASH = "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867";

const HOLD_TIMEOUT = 180_000;

export type ChooserAbortRecord = {
  step: string;
  rows: Array<[string, string]>;
  failed: Array<string>;
};

export const abortSummary = (record: ChooserAbortRecord) =>
  record.failed.length === 0 ? "ok" : `fail: ${record.failed.join(", ")}`;

function sourceDirectory() {
  return FileSystem.createDirectory(
    `${IOS ? FileSystem.documentDirectory : `${FileSystem.cacheDirectory}harness-saf/`}c2-qa/`,
  );
}

const source = () => FileSystem.createFile(`${sourceDirectory().uri}${NAME}`);

const codeOf = (cause: unknown) => (cause instanceof FileSystemError ? cause.code : String(cause));

async function names(uri: string): Promise<Array<string>> {
  const directory = FileSystem.createDirectory(uri);

  return directory.exists ? (await directory.list()).map((entry) => entry.basename).sort() : [];
}

const published = () => names(PickerTestHooks.importPublishedDirectory);

const staging = () => names(PickerTestHooks.importStagingDirectory);

const same = (a: Array<string>, b: Array<string>) => JSON.stringify(a) === JSON.stringify(b);

const intact = async (file: File) =>
  file.size === 21 && (await file.text()) === TEXT && (await file.hash("sha256")) === HASH;

async function until(check: () => Promise<boolean>, timeout = 5000): Promise<boolean> {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    if (await check()) {
      return true;
    }

    await wait(50);
  }

  return false;
}

/** Android's background event still runs behind DocumentsUI, unlike JS timers. */
function coveredHost(): Promise<void> {
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        return;
      }

      subscription.remove();
      resolve();
    });
  });
}

/** C2 real UI driver. The flow selects the late file itself; selection is never scripted. */
export class PickerChooserAbortChecks {
  private records: Array<ChooserAbortRecord> = [];
  private listeners = new Set<() => void>();
  private baseline: Array<string> = [];
  private settlements = 0;
  private outcome = "pending";
  private owned: Array<File> = [];
  private phase = "preparing";
  private abortTask: Promise<void> = Promise.resolve();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords() {
    return this.records;
  }

  phaseLine() {
    return `c2 phase: ${this.phase}`;
  }

  latestLine() {
    const record = this.records.at(-1);

    return record === undefined
      ? "c2 latest: none"
      : `c2 latest: ${record.step} ${abortSummary(record)}`;
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private verdict(step: string, checks: Array<[string, unknown, boolean]>) {
    this.records.push({
      step,
      rows: checks.map(([field, value]) => [field, String(value)]),
      failed: checks.flatMap(([field, , ok]) => (ok ? [] : [field])),
    });
    this.phase = step;
    this.emit();
  }

  async prepare(): Promise<void> {
    PickerTestHooks.reset();
    this.records = [];
    this.settlements = 0;
    this.outcome = "pending";
    const directory = sourceDirectory();

    if (!directory.exists) {
      directory.create({ intermediates: true });
    }

    await source().writeText(TEXT);
    this.baseline = await published();
    const clean = (await staging()).length === 0;
    const fixture = await intact(source());
    const free = !(await PickerTestHooks.hasPresentation());
    this.verdict("ready", [
      ["fixture intact", fixture, fixture],
      ["staging empty", clean, clean],
      ["gate free", free, free],
      [
        "presentations",
        PickerTestHooks.presentationsStarted,
        PickerTestHooks.presentationsStarted === 0,
      ],
    ]);
  }

  private pick(signal?: AbortSignal) {
    return Picker.pickFile({
      mode: "copy",
      signal,
      initialDirectory: IOS ? sourceDirectory() : undefined,
    });
  }

  start(): void {
    this.phase = "chooser pending";
    this.emit();
    PickerTestHooks.holdNextPick("dismissal", HOLD_TIMEOUT);
    const controller = new AbortController();
    // Subscribe before native presentation so the Android background event cannot be missed.
    const covered = IOS ? wait(10_000) : coveredHost();

    const request = this.pick(controller.signal).then(
      (file) => {
        this.settlements += 1;
        this.outcome = file === undefined ? "dismissed" : "picked";

        if (file !== undefined) {
          this.owned.push(file);
        }
      },
      (cause: unknown) => {
        this.settlements += 1;
        this.outcome = codeOf(cause);
      },
    );

    this.abortTask = (async () => {
      await covered;
      const gateBefore = await PickerTestHooks.hasPresentation();
      const started = Date.now();
      controller.abort();
      // Native promise delivery continues behind DocumentsUI; JS polling timers do not.

      const rejected = await Promise.race([request.then(() => true), wait(5000).then(() => false)]);

      const elapsed = Date.now() - started;
      // Do not await the original on a broken cancellation path: retain a failing verdict.

      if (rejected) {
        await request;
      }

      const gateAfter = await PickerTestHooks.hasPresentation();
      let competitor = "pending";
      let competitorSettlements = 0;
      const secondController = new AbortController();

      const second = this.pick(secondController.signal).then(
        (file) => {
          competitorSettlements += 1;
          competitor = file === undefined ? "dismissed" : "picked";

          if (file !== undefined) {
            this.owned.push(file);
          }
        },
        (cause: unknown) => {
          competitorSettlements += 1;
          competitor = codeOf(cause);
        },
      );

      const refused = await Promise.race([second.then(() => true), wait(5000).then(() => false)]);

      if (!refused) {
        secondController.abort();
      }

      await second;
      const gateAfterCompetitor = await PickerTestHooks.hasPresentation();
      this.verdict("aborted", [
        ["gate before abort", gateBefore, gateBefore],
        ["old result", this.outcome, this.outcome === "cancelled"],
        ["old settlements", this.settlements, this.settlements === 1],
        ["abort under 1 s", rejected && elapsed < 1000, rejected && elapsed < 1000],
        ["gate after abort", gateAfter, gateAfter],
        ["competitor result", competitor, refused && competitor === "invalidArgument"],
        ["competitor settlements", competitorSettlements, competitorSettlements === 1],
        ["gate after competitor", gateAfterCompetitor, gateAfterCompetitor],
        [
          "presentations",
          PickerTestHooks.presentationsStarted,
          PickerTestHooks.presentationsStarted === 1,
        ],
        [
          "hold state",
          PickerTestHooks.pickHoldStatus.state,
          PickerTestHooks.pickHoldStatus.state === (IOS ? "held" : "armed"),
        ],
      ]);
    })().catch((cause: unknown) => this.verdict("aborted", [["error", codeOf(cause), false]]));
  }

  async release(): Promise<void> {
    await this.abortTask;

    try {
      const held = await PickerTestHooks.awaitPickHold(5000);
      this.verdict("late", [
        ["dismissal held", held.state, held.state === "held" && held.stage === "dismissal"],
        ["old result", this.outcome, this.outcome === "cancelled"],
        ["old settlements", this.settlements, this.settlements === 1],
      ]);
    } finally {
      PickerTestHooks.releasePickHold();
    }

    const free = await until(async () => !(await PickerTestHooks.hasPresentation()));
    const clean = await until(async () => (await staging()).length === 0);
    const unchanged = same(await published(), this.baseline);
    const fixture = await intact(source());
    this.verdict("released", [
      ["gate free", free, free],
      [
        "hold released",
        PickerTestHooks.pickHoldStatus.state,
        PickerTestHooks.pickHoldStatus.state === "released",
      ],
      ["old settlements", this.settlements, this.settlements === 1],
      ["no late import", unchanged, unchanged],
      [
        "no sink opened",
        PickerTestHooks.importSinksOpened,
        PickerTestHooks.importSinksOpened === 0,
      ],
      ["staging empty", clean, clean],
      ["source intact", fixture, fixture],
    ]);
  }

  async followup(): Promise<void> {
    let count = 0;

    const file = await this.pick().then((value) => {
      count += 1;

      return value;
    });

    if (file !== undefined) {
      this.owned.push(file);
    }

    const bytes = file !== undefined && (await intact(file));

    const privateCopy =
      file !== undefined && file.uri.startsWith(PickerTestHooks.importPublishedDirectory);

    this.verdict("followup", [
      ["fresh result", file === undefined ? "dismissed" : "imported", file !== undefined],
      ["fresh settlements", count, count === 1],
      ["private copy", privateCopy, privateCopy],
      ["bytes match", bytes, bytes],
      [
        "presentations",
        PickerTestHooks.presentationsStarted,
        PickerTestHooks.presentationsStarted === 2,
      ],
      ["old settlements", this.settlements, this.settlements === 1],
    ]);
    await this.discardCopies();
    const clean = same(await published(), this.baseline) && (await staging()).length === 0;
    const free = await until(async () => !(await PickerTestHooks.hasPresentation()));
    this.verdict("restored", [
      ["imports restored", clean, clean],
      ["gate free", free, free],
    ]);
  }

  private async discardCopies(): Promise<void> {
    for (const file of this.owned) {
      const root = PickerTestHooks.importPublishedDirectory;

      if (!file.uri.startsWith(root)) {
        continue;
      }

      const folder = file.uri.slice(root.length).split("/")[0];

      if (folder) {
        await FileSystem.createDirectory(`${root}${folder}/`).remove({ idempotent: true });
      }
    }

    this.owned = [];
  }

  async cleanup(): Promise<void> {
    PickerTestHooks.releasePickHold();
    await this.discardCopies();
    await sourceDirectory().remove({ idempotent: true });
    const all = this.records.every((record) => abortSummary(record) === "ok");
    const unchanged = same(await published(), this.baseline);
    const clean = (await staging()).length === 0;
    const free = !(await PickerTestHooks.hasPresentation());
    this.verdict("cleanup", [
      ["all preceding verdicts", all, all],
      ["fixture removed", !sourceDirectory().exists, !sourceDirectory().exists],
      ["imports restored", unchanged, unchanged],
      ["staging empty", clean, clean],
      ["gate free", free, free],
    ]);
  }
}
