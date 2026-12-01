import { Platform } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { array, boolean, number, object, optional, parse, picklist, string } from "valibot";
import type { InferOutput } from "valibot";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import type { ShareBatchRecord } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

/**
 * SH7 / SH8 / SH10 / SH12 timing-window driver, built on the September 27, 2026 test seams.
 *
 * - **SH10 later / cleanup / sweep / stream**: one-shot faults (`failNextShareCopy`,
 *   `failNextShareCleanup`, `failNextSweep`) and, on Android, the `failstream-` provider
 *   entry. Each share must reject before any sheet, keep the primary error, and leave no batch
 *   (or, for the failed cleanup, exactly one `preparing` batch that the next sweep removes).
 * - **SH8 commit**: parks the share at `after-presentation` (sheet accepted, expiry not yet
 *   written), aborts it there and releases. The abort must be ignored; the flow dismisses the
 *   sheet and the share settles `dismissed` once.
 * - **SH8 visible**: no hold. The driver aborts once the batch's presentation record is written
 *   (the sheet is up), which must also be ignored until the flow dismisses the sheet. An
 *   `AbortSignal` fires once, so each abort point needs its own request.
 * - **SH7 retry**: parks an armed share before presentation, aborts it, arms
 *   `releaseHoldOnNextPresentation` and retries. The retry's own presentation releases the old
 *   worker, which must unwind (batch removed, no second settlement, no late progress) while the
 *   retry sheet is still up. The flow then dismisses the retry sheet.
 * - **SH12 kill**: parks the share at `after-presentation` and waits for the flow's kill. After
 *   the relaunch, **Inspect after kill** reads the batch (`armed`, no expiry), runs the production
 *   sweep with the wall clock, and expects `presented` with a fresh 24-hour grace.
 *
 * While a share sheet is up on Android the app is paused and JS timers do not run, so every wait
 * inside a sheet scenario polls native calls only. Expected values come from the fixture
 * constants and the 24-hour lifetime, never from library output.
 */

/** One record per request. The schema is the type, so the ledger check cannot drift from it. */
const recordSchema = object({
  scenario: picklist([
    "later",
    "cleanup",
    "sweep",
    "stream",
    "commit",
    "visible",
    "retry",
    "kill",
    "inspect",
    "sheet-kill",
    "sheet-inspect",
  ]),
  entry: number(),
  /** What happened so far, e.g. `sheet up`, `awaiting kill`, `settled`, `inspected`. */
  phase: string(),
  batchId: string(),
  startedAt: number(),
  /** True once every check has been filled in. */
  done: boolean(),
  checks: array(object({ field: string(), actual: string(), expected: string() })),
  /** Only the sheet-up kill captures these; the commit-window kill has no expiry yet. */
  presentedExpiry: optional(number()),
  originRuntime: optional(string()),
});

export type WindowRecord = InferOutput<typeof recordSchema>;

export type WindowScenario = WindowRecord["scenario"];

export type WindowCheck = WindowRecord["checks"][number];

/** The ledger this driver writes, checked when a relaunched runtime reads it back. */
const ledgerSchema = object({ records: optional(array(recordSchema)) });

const HOUR = 60 * 60 * 1000;

const RUNTIME = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** The native retention lifetime, from the sharing contract. */
const LIFETIME_MS = 24 * HOUR;

/** A kill hold must outlive the flow's restart and navigation; it fails loudly afterwards. */
const KILL_HOLD_TIMEOUT_MS = 5 * 60 * 1000;

const HOLD_TIMEOUT_MS = 60 * 1000;

const AWAIT_HOLD_MS = 10_000;

const NATIVE_WAIT_MS = 5000;

const FIRST_TEXT = "SH10 owned first attachment 20260927\n";

const SECOND_TEXT = "SH10 owned second attachment 20260927\n";

const STREAM_TEXT = "0123456789abcdef and the rest never arrives 20260927\n";

export const WINDOW_FIXTURE = {
  first: "first.txt",
  second: "second.txt",
  ledger: "ledger.json",
  /** Served by HarnessContentProvider as a 16-byte prefix and then a pipe error (Android). */
  stream: "failstream-window-sh10.txt",
} as const;

const INJECTED_COPY = "Injected share copy failure";

const INJECTED_CLEANUP = "Injected share cleanup failure";

const INJECTED_SWEEP = "Injected share-cache sweep failure";

/** Records a sheet scenario leaves open, and the kill record awaiting inspection. */
const OPEN_PHASES = new Set(["sheet up", "retry sheet up", "awaiting kill"]);

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}window-checks/`);
}

function fixtureFile(name: string): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${name}`);
}

function streamBacking(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);
}

function streamSource(): File {
  return FileSystem.createFile(
    `content://com.nitrofilemanagerexample.harness/${WINDOW_FIXTURE.stream}`,
  );
}

function codeOf(error: Error): string {
  return error instanceof FileSystemError ? error.code : error.message;
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

/**
 * Polls a native condition without JS timers, which Android pauses while the chooser is in
 * front. Each iteration awaits one native round trip. Running out is a failure, never evidence.
 */
async function nativeEventually(check: () => Promise<boolean>, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await check()) {
      return true;
    }

    await SharingTestHooks.listBatches();
  }

  return check();
}

function find(list: Array<ShareBatchRecord>, id: string): ShareBatchRecord | undefined {
  return list.find((record) => record.id === id);
}

async function batch(id: string): Promise<ShareBatchRecord | undefined> {
  return find(await SharingTestHooks.listBatches(), id);
}

async function batchIds(): Promise<Array<string>> {
  return (await SharingTestHooks.listBatches()).map((record) => record.id);
}

function describeBatch(record: ShareBatchRecord | undefined): string {
  return record === undefined ? "removed" : record.state;
}

/** `true` when `value` lies in `[low, high]`, allowing 1 ms for iOS's seconds-based record. */
function within(value: number | undefined, low: number, high: number): boolean {
  return value !== undefined && value >= low - 1 && value <= high + 1;
}

export function summaryOf(record: WindowRecord): string {
  if (!record.done) {
    return "pending";
  }

  const failed = record.checks.filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

/** One share, tracked: settlements, result, message, progress before and after settling. */
function startShare(files: Array<File>, signal?: AbortSignal) {
  const state = {
    settlements: 0,
    result: "pending",
    message: "",
    progress: 0,
    lateProgress: 0,
    settled: false,
  };

  const done = (async () => {
    try {
      const outcome = await Sharing.share(files, {
        signal,
        onProgress: () => {
          if (state.settled) {
            state.lateProgress += 1;
          } else {
            state.progress += 1;
          }
        },
      });

      state.result = outcome.outcome;
    } catch (error) {
      state.result = error instanceof Error ? codeOf(error) : String(error);
      state.message = messageOf(error);
    }

    state.settlements += 1;
    state.settled = true;
  })();

  return { state, done };
}

type Share = ReturnType<typeof startShare>;

type CheckValue = string | number | boolean | undefined;

const check = (field: string, actual: CheckValue, expected: CheckValue): WindowCheck => ({
  field,
  actual: String(actual),
  expected: String(expected),
});

/** Example-only driver. Every change is written to the ledger before listeners are told. */
export class SharingWindowChecks {
  private records: Array<WindowRecord> = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<WindowRecord> {
    return this.records;
  }

  /** `hold: <state>[ <stage>]`, read live from the native hold. */
  holdLine(): string {
    const status = SharingTestHooks.holdStatus;

    return status.stage === undefined
      ? `hold: ${status.state}`
      : `hold: ${status.state} ${status.stage}`;
  }

  hasOpenRecord(): boolean {
    return this.records.some((record) => OPEN_PHASES.has(record.phase));
  }

  awaitingKill(): boolean {
    return this.records.some((record) => record.phase === "awaiting kill");
  }

  /** `window latest: <scenario>/<n> <phase> <summary>`, so flows never read a results row. */
  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "window latest: none"
      : `window latest: ${record.scenario}/${record.entry} ${record.phase} ${summaryOf(record)}`;
  }

  /** `pending` while a record is open, `ok` when every record is ok, otherwise `fail`. */
  summaryAll(running: boolean): string {
    if (running || this.records.length === 0) {
      return "pending";
    }

    const summaries = this.records.map(summaryOf);

    if (summaries.some((summary) => summary === "pending")) {
      return "pending";
    }

    return summaries.every((summary) => summary === "ok") ? "ok" : "fail";
  }

  private async save(): Promise<void> {
    await fixtureFile(WINDOW_FIXTURE.ledger).writeText(
      JSON.stringify({ version: 1, records: this.records }),
    );

    for (const listener of this.listeners) {
      listener();
    }
  }

  private add(scenario: WindowScenario): WindowRecord {
    const entry = this.records.filter((record) => record.scenario === scenario).length + 1;

    const record: WindowRecord = {
      scenario,
      entry,
      phase: "starting",
      batchId: "none",
      startedAt: Date.now(),
      done: false,
      checks: [],
    };

    // Append at the bottom so rows recorded earlier never move.
    this.records = [...this.records, record];

    return record;
  }

  private update(record: WindowRecord, patch: Partial<WindowRecord>): WindowRecord {
    const updated = { ...record, ...patch };
    this.records = this.records.map((candidate) =>
      candidate.scenario === record.scenario && candidate.entry === record.entry
        ? updated
        : candidate,
    );

    return updated;
  }

  private async fail(record: WindowRecord, reason: string): Promise<void> {
    SharingTestHooks.reset();
    this.update(record, { phase: `error: ${reason}`, done: true });
    await this.save();
  }

  /** Idempotent: writes each fixture only when it differs, and loads the ledger if present. */
  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    for (const [name, text] of [
      [WINDOW_FIXTURE.first, FIRST_TEXT],
      [WINDOW_FIXTURE.second, SECOND_TEXT],
    ] as const) {
      const file = fixtureFile(name);

      if (!file.exists || (await file.text()) !== text) {
        await file.writeText(text);
      }
    }

    if (Platform.OS === "android") {
      const backing = streamBacking();

      if (!backing.exists) {
        backing.create();
      }

      const file = FileSystem.createFile(`${backing.uri}${WINDOW_FIXTURE.stream}`);

      if (!file.exists || (await file.text()) !== STREAM_TEXT) {
        await file.writeText(STREAM_TEXT);
      }
    }

    const ledger = fixtureFile(WINDOW_FIXTURE.ledger);

    if (ledger.exists) {
      const parsed = parse(ledgerSchema, JSON.parse(await ledger.text()));
      this.records = parsed.records ?? [];
    } else {
      this.records = [];
    }

    for (const listener of this.listeners) {
      listener();
    }

    const ready =
      fixtureFile(WINDOW_FIXTURE.first).size === FIRST_TEXT.length &&
      fixtureFile(WINDOW_FIXTURE.second).size === SECOND_TEXT.length;

    return [
      `window fixture ready: ${String(ready)}`,
      `window ledger records: ${this.records.length}`,
    ];
  }

  private async originalsIntact(): Promise<boolean> {
    return (
      (await fixtureFile(WINDOW_FIXTURE.first).text()) === FIRST_TEXT &&
      (await fixtureFile(WINDOW_FIXTURE.second).text()) === SECOND_TEXT
    );
  }

  /** Runs one faulted share that must reject before any sheet; returns what the checks need. */
  private async faulted(files: Array<File>) {
    const before = await batchIds();
    const share = startShare(files);
    await share.done;
    const left = (await batchIds()).filter((id) => !before.includes(id));
    const gateFree = await nativeEventually(async () => !(await presentationHeld()), 2000);

    return { share, left, gateFree };
  }

  /** SH10: a later attachment fails at its first write. */
  async runLaterAttachment(): Promise<void> {
    const record = this.add("later");
    await this.save();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.failNextShareCopy(1);

      const { share, left, gateFree } = await this.faulted([
        fixtureFile(WINDOW_FIXTURE.first),
        fixtureFile(WINDOW_FIXTURE.second),
      ]);

      this.update(record, {
        phase: "settled",
        done: true,
        checks: [
          check("result", share.state.result, "ioError"),
          check("copy error primary", share.state.message.includes(INJECTED_COPY), true),
          check("cleanup appended", share.state.message.includes("share cleanup"), false),
          check("settlements", share.state.settlements, 1),
          check("batches left", left.length, 0),
          check("gate free", gateFree, true),
          check("copy fault consumed", SharingTestHooks.shareCopyFailureArmed, false),
          check("cleanup attempts", SharingTestHooks.shareCleanupAttempts, 1),
          check("cleanup failures", SharingTestHooks.shareCleanupFailures, 0),
          check("originals intact", await this.originalsIntact(), true),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH10: the copy fails, then its cleanup fails too; the next sweep removes the batch. */
  async runFailedCleanup(): Promise<void> {
    let record = this.add("cleanup");
    await this.save();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.failNextShareCopy(1);
      SharingTestHooks.failNextShareCleanup();

      const { share, left, gateFree } = await this.faulted([
        fixtureFile(WINDOW_FIXTURE.first),
        fixtureFile(WINDOW_FIXTURE.second),
      ]);

      const message = share.state.message;
      const id = left.length === 1 ? left[0] : "none";

      const unpinned = await nativeEventually(
        async () => (await batch(id))?.pinned === false,
        NATIVE_WAIT_MS,
      );

      const kept = await batch(id);
      record = this.update(record, { batchId: id });
      await SharingTestHooks.sweep(Date.now());
      const swept = (await batch(id)) === undefined;
      this.update(record, {
        phase: "settled",
        done: true,
        checks: [
          check("result", share.state.result, "ioError"),
          check("copy error primary", message.includes(INJECTED_COPY), true),
          check("cleanup appended", message.includes(INJECTED_CLEANUP), true),
          check(
            "copy error first",
            message.indexOf(INJECTED_COPY) < message.indexOf(INJECTED_CLEANUP),
            true,
          ),
          check("settlements", share.state.settlements, 1),
          check("gate free", gateFree, true),
          check("cleanup attempts", SharingTestHooks.shareCleanupAttempts, 1),
          check("cleanup failures", SharingTestHooks.shareCleanupFailures, 1),
          check("batches left", left.length, 1),
          check("left batch unpinned", unpinned, true),
          check("left batch record", describeBatch(kept), "preparing"),
          check("removed by next sweep", swept, true),
          check("originals intact", await this.originalsIntact(), true),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH10: a persistent sweep error rejects the next share before copying. */
  async runSweepFailure(): Promise<void> {
    const record = this.add("sweep");
    await this.save();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.failNextSweep();
      const { share, left, gateFree } = await this.faulted([fixtureFile(WINDOW_FIXTURE.first)]);
      this.update(record, {
        phase: "settled",
        done: true,
        checks: [
          check("result", share.state.result, "ioError"),
          check("sweep error primary", share.state.message.includes(INJECTED_SWEEP), true),
          check("settlements", share.state.settlements, 1),
          check("progress events", share.state.progress, 0),
          check("batches left", left.length, 0),
          check("gate free", gateFree, true),
          check("sweep fault consumed", SharingTestHooks.sweepFailureArmed, false),
          check("cleanup failures", SharingTestHooks.shareCleanupFailures, 0),
          check("originals intact", await this.originalsIntact(), true),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH10 (Android): a real provider stream dies mid-copy on the second attachment. */
  async runStreamFailure(): Promise<void> {
    const record = this.add("stream");
    await this.save();

    try {
      SharingTestHooks.reset();

      const { share, left, gateFree } = await this.faulted([
        fixtureFile(WINDOW_FIXTURE.first),
        streamSource(),
      ]);

      this.update(record, {
        phase: "settled",
        done: true,
        checks: [
          check("result", share.state.result, "ioError"),
          check("read error primary", !share.state.message.includes("Injected"), true),
          check("cleanup appended", share.state.message.includes("share cleanup"), false),
          check("settlements", share.state.settlements, 1),
          check("batches left", left.length, 0),
          check("gate free", gateFree, true),
          check("cleanup attempts", SharingTestHooks.shareCleanupAttempts, 1),
          check("cleanup failures", SharingTestHooks.shareCleanupFailures, 0),
          check("originals intact", await this.originalsIntact(), true),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /**
   * SH8: abort at the after-presentation hold and again under the sheet. Resolves once the
   * sheet is up with both aborts ignored; the settlement is recorded when the flow dismisses.
   */
  async runAbortAfterCommit(): Promise<void> {
    let record = this.add("commit");
    await this.save();
    const controller = new AbortController();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.holdNextShare("after-presentation", HOLD_TIMEOUT_MS);
      const share = startShare([fixtureFile(WINDOW_FIXTURE.first)], controller.signal);
      const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
      const id = held.batchId ?? "none";
      const atHold = await batch(id);
      controller.abort();
      // One native round trip lets a (wrong) rejection reach JS before the next read.
      await SharingTestHooks.listBatches();
      const ignoredAtHold = !share.state.settled;
      const gateAtHold = await presentationHeld();
      const releasedAt = Date.now();
      SharingTestHooks.releaseHold();

      const expiryWritten = await nativeEventually(
        async () => (await batch(id))?.state === "presented",
        NATIVE_WAIT_MS,
      );

      const pendingAfterRelease = !share.state.settled;

      const early: Array<WindowCheck> = [
        check("stage at hold", held.stage, "after-presentation"),
        check("record at hold", describeBatch(atHold), "armed"),
        check("expiry at hold", atHold?.expiresAt === undefined, true),
        check("abort at hold ignored", ignoredAtHold, true),
        check("sheet kept after abort", gateAtHold, true),
        check("expiry written after release", expiryWritten, true),
        check("pending after release", pendingAfterRelease, true),
      ];

      record = this.update(record, { phase: "sheet up", batchId: id, checks: early });
      await this.save();

      void this.settleCommit(record, share, releasedAt);
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH8 abort under the sheet; also the SH10 presentation-counter positive control. */
  async runAbortUnderSheet(): Promise<void> {
    let record = this.add("visible");
    await this.save();
    const controller = new AbortController();

    try {
      SharingTestHooks.reset();
      const attemptsBefore = SharingTestHooks.sharePresentationAttempts;
      const before = await batchIds();
      const share = startShare([fixtureFile(WINDOW_FIXTURE.first)], controller.signal);
      let id = "none";

      const presented = await nativeEventually(async () => {
        const added = (await SharingTestHooks.listBatches()).filter(
          (entry) => !before.includes(entry.id),
        );

        id = added.length === 1 ? added[0].id : "none";

        return added.length === 1 && added[0].state === "presented";
      }, AWAIT_HOLD_MS);

      const abortedAt = Date.now();
      controller.abort();
      await SharingTestHooks.listBatches();
      const ignored = !share.state.settled;
      const gate = await presentationHeld();
      record = this.update(record, {
        phase: "sheet up",
        batchId: id,
        checks: [
          check("presentation attempts before share", attemptsBefore, 0),
          check("sheet up before abort", presented, true),
          check("presentation attempts under sheet", SharingTestHooks.sharePresentationAttempts, 1),
          check("abort under sheet ignored", ignored, true),
          check("sheet kept after abort", gate, true),
        ],
      });
      await this.save();

      void this.settleCommit(record, share, abortedAt);
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  private async settleCommit(record: WindowRecord, share: Share, releasedAt: number) {
    await share.done;
    const gateFree = await nativeEventually(async () => !(await presentationHeld()), 2000);
    const kept = await batch(record.batchId);
    const presentationChecks: Array<WindowCheck> = [];

    if (record.scenario === "visible") {
      presentationChecks.push(
        check(
          "presentation attempts after dismissal",
          SharingTestHooks.sharePresentationAttempts,
          1,
        ),
      );
      SharingTestHooks.reset();
      presentationChecks.push(
        check("presentation attempts after reset", SharingTestHooks.sharePresentationAttempts, 0),
      );
    }

    this.update(record, {
      phase: "settled",
      done: true,
      checks: [
        ...record.checks,
        ...presentationChecks,
        check("result", share.state.result, "dismissed"),
        check("settlements", share.state.settlements, 1),
        check("late progress", share.state.lateProgress, 0),
        check("batch after settle", describeBatch(kept), "presented"),
        check(
          "expiry from presentation",
          within(kept?.expiresAt, record.startedAt + LIFETIME_MS, releasedAt + LIFETIME_MS),
          true,
        ),
        check("gate free after settle", gateFree, true),
      ],
    });
    await this.save();
  }

  /**
   * SH7: abort a share parked with an armed batch, retry, and let the retry's presentation
   * release the old worker. Resolves once the old worker has unwound under the retry sheet.
   */
  async runRetryUnderSheet(): Promise<void> {
    let record = this.add("retry");
    await this.save();
    const controller = new AbortController();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT_MS);
      const old = startShare([fixtureFile(WINDOW_FIXTURE.first)], controller.signal);
      const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
      const oldId = held.batchId ?? "none";
      const oldAtHold = await batch(oldId);
      controller.abort();
      await old.done;
      const oldResult = old.state.result;
      const before = await batchIds();
      SharingTestHooks.releaseHoldOnNextPresentation();
      const armed = SharingTestHooks.releaseOnNextPresentationArmed;
      const retry = startShare([fixtureFile(WINDOW_FIXTURE.first)]);

      const releasedByRetry = await nativeEventually(
        () => Promise.resolve(SharingTestHooks.holdStatus.state === "released"),
        AWAIT_HOLD_MS,
      );

      const oldRemoved = await nativeEventually(
        async () => (await batch(oldId)) === undefined,
        NATIVE_WAIT_MS,
      );

      const added = (await batchIds()).filter((id) => !before.includes(id));

      const early: Array<WindowCheck> = [
        check("old record at hold", describeBatch(oldAtHold), "armed"),
        check("old result", oldResult, "cancelled"),
        check("release armed", armed, true),
        check("released by retry presentation", releasedByRetry, true),
        check(
          "release disarmed after firing",
          SharingTestHooks.releaseOnNextPresentationArmed,
          false,
        ),
        check("old staging removed under sheet", oldRemoved, true),
        check("old settlements under sheet", old.state.settlements, 1),
        check("old late progress under sheet", old.state.lateProgress, 0),
        check("retry pending under sheet", retry.state.settled, false),
        check("retry sheet holds gate", await presentationHeld(), true),
        check("retry batches", added.length, 1),
      ];

      record = this.update(record, {
        phase: "retry sheet up",
        batchId: added.length === 1 ? added[0] : "none",
        checks: early,
      });
      await this.save();

      void this.settleRetry(record, old, retry);
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  private async settleRetry(record: WindowRecord, old: Share, retry: Share) {
    await retry.done;
    const gateFree = await nativeEventually(async () => !(await presentationHeld()), 2000);
    this.update(record, {
      phase: "settled",
      done: true,
      checks: [
        ...record.checks,
        check("retry result", retry.state.result, "dismissed"),
        check("retry settlements", retry.state.settlements, 1),
        check("retry batch", describeBatch(await batch(record.batchId)), "presented"),
        check("old settlements after", old.state.settlements, 1),
        check("old late progress after", old.state.lateProgress, 0),
        check("gate free after settle", gateFree, true),
      ],
    });
    await this.save();
  }

  /** SH12: park at after-presentation for the flow's kill. Never awaited past the hold. */
  async runKillAfterCommit(): Promise<void> {
    let record = this.add("kill");
    await this.save();

    try {
      SharingTestHooks.reset();
      SharingTestHooks.holdNextShare("after-presentation", KILL_HOLD_TIMEOUT_MS);
      const share = startShare([fixtureFile(WINDOW_FIXTURE.first)]);
      void share.done.then(async () => {
        if (record.phase !== "awaiting kill") {
          return;
        }

        record = this.update(record, { phase: `settled before kill: ${share.state.result}` });
        await this.save();
      });
      const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
      const id = held.batchId ?? "none";
      const atHold = await batch(id);
      record = this.update(record, {
        phase: "awaiting kill",
        batchId: id,
        checks: [
          check("stage at hold", held.stage, "after-presentation"),
          check("record at hold", describeBatch(atHold), "armed"),
          check("expiry at hold", atHold?.expiresAt === undefined, true),
          check("sheet up at hold", await presentationHeld(), true),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(record, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH12, after the flow's kill and relaunch: the batch reads armed until the sweep renews it. */
  async inspectAfterKill(): Promise<void> {
    if (
      this.records.some(
        (record) => record.scenario === "sheet-kill" && record.phase === "awaiting kill",
      )
    ) {
      await this.inspectPresentedKill();

      return;
    }

    const waiting = this.records.filter((record) => record.phase === "awaiting kill");
    const inspect = this.add("inspect");
    await this.save();

    try {
      const relaunched = SharingTestHooks.holdStatus.state === "idle";
      const list = await SharingTestHooks.listBatches();
      const sweepAt = Date.now();
      await SharingTestHooks.sweep(sweepAt);
      const sweptAt = Date.now();
      const after = await SharingTestHooks.listBatches();

      for (const record of waiting) {
        const kept = find(list, record.batchId);
        const renewed = find(after, record.batchId);
        this.update(record, {
          phase: "inspected",
          done: true,
          checks: [
            ...record.checks,
            check("record after kill", describeBatch(kept), "armed"),
            check("expiry after kill", kept !== undefined && kept.expiresAt === undefined, true),
            check("unpinned after kill", kept?.pinned, false),
            check("record after sweep", describeBatch(renewed), "presented"),
            check(
              "fresh 24-hour grace",
              within(renewed?.expiresAt, sweepAt + LIFETIME_MS, sweptAt + LIFETIME_MS),
              true,
            ),
            check("items kept", renewed?.itemCount, 1),
          ],
        });

        if (renewed !== undefined) {
          await FileSystem.createDirectory(renewed.uri).remove();
        }
      }

      const cleaned = (await batchIds()).filter((id) =>
        waiting.some((record) => record.batchId === id),
      );

      this.update(inspect, {
        phase: "inspected",
        done: true,
        checks: [
          check("kill records inspected", waiting.length, 1),
          check("hold idle after relaunch", relaunched, true),
          check("kill batches removed after", cleaned.length, 0),
        ],
      });
      await this.save();
    } catch (error) {
      await this.fail(inspect, error instanceof Error ? codeOf(error) : String(error));
    }
  }

  /** SH12: no injected hold; the persisted presentation expiry must exist before the kill. */
  async runKillUnderSheet(): Promise<void> {
    let record = this.add("sheet-kill");
    await this.save();

    try {
      SharingTestHooks.reset();
      const before = await batchIds();
      const share = startShare([fixtureFile(WINDOW_FIXTURE.first)]);
      let presented: ShareBatchRecord | undefined;

      const written = await nativeEventually(async () => {
        const added = (await SharingTestHooks.listBatches()).filter(
          (entry) => !before.includes(entry.id),
        );

        presented = added.length === 1 ? added[0] : undefined;

        return presented?.state === "presented" && presented.expiresAt !== undefined;
      }, AWAIT_HOLD_MS);

      const observedAt = Date.now();

      const copy =
        presented === undefined
          ? undefined
          : FileSystem.createFile(`${presented.uri}0/${WINDOW_FIXTURE.first}`);

      record = this.update(record, {
        phase: "awaiting kill",
        batchId: presented?.id ?? "none",
        presentedExpiry: presented?.expiresAt,
        originRuntime: RUNTIME,
        checks: [
          check("presentation persisted before kill", written, true),
          check(
            "expiry from original presentation",
            within(presented?.expiresAt, record.startedAt + LIFETIME_MS, observedAt + LIFETIME_MS),
            true,
          ),
          check("items before kill", presented?.itemCount, 1),
          check("copy bytes before kill", await copy?.text(), FIRST_TEXT),
          check("copy size before kill", copy?.size, FIRST_TEXT.length),
          check("promise pending before kill", share.state.settled, false),
          check("settlements before kill", share.state.settlements, 0),
          check("gate held before kill", await presentationHeld(), true),
          check("originals intact before kill", await this.originalsIntact(), true),
        ],
      });
      await this.save();

      // A dismissal/handoff before termination invalidates the durable kill evidence.
      void share.done.then(async () => {
        if (record.phase !== "awaiting kill") {
          return;
        }

        record = this.update(record, {
          phase: `settled before kill: ${share.state.result}`,
          done: true,
          checks: [...record.checks, check("settled before kill", true, false)],
        });
        await this.save();
      });
    } catch (error) {
      this.update(record, {
        phase: "error: sheet kill setup",
        done: true,
        checks: [check("setup completed", String(error), "success")],
      });
      await this.save();
    }
  }

  /** A normally presented batch retains its original expiry; it is not an armed recovery. */
  private async inspectPresentedKill(): Promise<void> {
    const waiting = this.records.filter(
      (record) => record.scenario === "sheet-kill" && record.phase === "awaiting kill",
    );

    const inspect = this.add("sheet-inspect");
    await this.save();

    try {
      for (const record of waiting) {
        const kept = await batch(record.batchId);

        const copy =
          kept === undefined
            ? undefined
            : FileSystem.createFile(`${kept.uri}0/${WINDOW_FIXTURE.first}`);

        const bytesBefore = await copy?.text();
        const gateFree = !(await presentationHeld());
        await SharingTestHooks.sweep(Date.now());
        const after = await batch(record.batchId);
        this.update(record, {
          phase: "inspected",
          done: true,
          checks: [
            ...record.checks,
            check(
              "different runtime after kill",
              record.originRuntime !== undefined && record.originRuntime !== RUNTIME,
              true,
            ),
            check("record after kill", describeBatch(kept), "presented"),
            check(
              "original expiry after kill",
              record.presentedExpiry !== undefined && kept?.expiresAt === record.presentedExpiry,
              true,
            ),
            check("unpinned after kill", kept?.pinned, false),
            check("gate free after kill", gateFree, true),
            check("copy bytes after kill", bytesBefore, FIRST_TEXT),
            check("record after sweep", describeBatch(after), "presented"),
            check(
              "original expiry after sweep",
              record.presentedExpiry !== undefined && after?.expiresAt === record.presentedExpiry,
              true,
            ),
            check("items after sweep", after?.itemCount, 1),
            check("copy bytes after sweep", await copy?.text(), FIRST_TEXT),
          ],
        });

        if (after !== undefined) {
          await FileSystem.createDirectory(after.uri).remove();
        }
      }

      const left = (await batchIds()).filter((id) =>
        waiting.some((record) => record.batchId === id),
      );

      this.update(inspect, {
        phase: "inspected",
        done: true,
        checks: [
          check("presented kill records inspected", waiting.length, 1),
          check("owned batches removed", left.length, 0),
        ],
      });
      await this.save();
    } catch (error) {
      this.update(inspect, {
        phase: "error: presented kill inspection",
        done: true,
        checks: [check("inspection completed", String(error), "success")],
      });
      await this.save();
    }
  }

  /**
   * Release any hold and fault, remove the share-cache batches these records own (the sheet
   * scenarios retain theirs for 24 hours), and remove the owned folder, ledger included.
   */
  async cleanup(): Promise<void> {
    SharingTestHooks.reset();
    const owned = new Set(this.records.map((record) => record.batchId));

    for (const record of await SharingTestHooks.listBatches()) {
      if (owned.has(record.id)) {
        await FileSystem.createDirectory(record.uri).remove({ idempotent: true });
      }
    }

    await fixtureDirectory().remove({ idempotent: true });

    if (Platform.OS === "android") {
      await FileSystem.createFile(`${streamBacking().uri}${WINDOW_FIXTURE.stream}`).remove({
        idempotent: true,
      });
    }

    this.records = [];
  }
}

export const windowChecks = new SharingWindowChecks();
