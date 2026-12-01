import { Platform } from "react-native";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { array, boolean, number, object, optional, parse, picklist, string } from "valibot";
import type { InferOutput } from "valibot";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import type { ShareBatchRecord } from "../../../../test-hooks/testing";

/**
 * AS-9 / SH12 crash recovery driver, plus the AS-6 / SH7 abort-and-retry leg.
 *
 * A kill is done by the flow (`restart-app`), never by the driver. Every record is kept in an
 * owned ledger file, `cache/recovery/ledger.json`, so what a scenario captured before the kill
 * (batch id, timestamps, handoff outcome) is still there after the relaunch.
 *
 * - **preparation**: holds the next share before its first source read (the batch record reads
 *   `preparing`), so the flow can kill mid-preparation once the hold row reads `hold: held`.
 * - **armed**: holds the next share after every copy is ready and the record reads `armed`,
 *   before presentation: the ambiguous "handoff may have happened" window.
 * - **handoff**: a plain share; the flow picks a recipient, then kills after the handoff.
 * - **Inspect after relaunch** reads every waiting record's batch from native persistence, then
 *   starts one gated recovery share. That share runs the production retention sweep before its
 *   hold, so the records read at the hold are the sweep's result. The recovery share is then
 *   aborted and released, and its own staging must disappear.
 * - **sweep**: seeds batches and runs the production sweep with an injected clock.
 * - **retry** (AS-6): aborts a held preparation, retries at once while the old worker is still
 *   parked, then releases the old worker after the retry settled.
 *
 * Expected values are computed here from the fixture constants and the 24-hour retention
 * lifetime, never read back from the library output.
 */

/** One record per request. The schema is the type, so the ledger check cannot drift from it. */
const recordSchema = object({
  scenario: picklist(["preparation", "armed", "handoff", "recovery", "sweep", "retry"]),
  entry: number(),
  /** What happened so far, e.g. `gate held`, `handed off`, `inspected`. */
  phase: string(),
  /** The share-cache batch this record follows, or `none`. */
  batchId: string(),
  startedAt: number(),
  /** When the hold was reached or the share settled. */
  readyAt: number(),
  /** Android handoff only: the staged attachment's provider URI, for the host-side read. */
  providerUri: optional(string()),
  /** True once every check has been filled in. */
  done: boolean(),
  checks: array(object({ field: string(), actual: string(), expected: string() })),
});

export type RecoveryRecord = InferOutput<typeof recordSchema>;

export type RecoveryScenario = RecoveryRecord["scenario"];

export type RecoveryCheck = RecoveryRecord["checks"][number];

export type StagingRow = { label: string; batches: Array<string> };

/** The ledger this driver writes, checked when a relaunched runtime reads it back. */
const ledgerSchema = object({ records: optional(array(recordSchema)) });

const HOUR = 60 * 60 * 1000;

/** The native retention lifetime, from the sharing contract. */
export const LIFETIME_MS = 24 * HOUR;

/** A kill hold must outlive the flow's restart and navigation; it fails loudly afterwards. */
const KILL_HOLD_TIMEOUT_MS = 5 * 60 * 1000;

const HOLD_TIMEOUT_MS = 60 * 1000;

const AWAIT_HOLD_MS = 10_000;

const CLEANUP_WAIT_MS = 5000;

const APP_ID = "com.nitrofilemanagerexample";

const SOURCE_TEXT = "AS-9 owned recovery source 20260923\n";

export const RECOVERY_FIXTURE = {
  name: "recovery.txt",
  text: SOURCE_TEXT,
  // ASCII only, so byte length equals string length; checked against File.size after writing.
  size: SOURCE_TEXT.length,
  ledger: "ledger.json",
} as const;

/** Records a kill scenario leaves waiting for **Inspect after relaunch**. */
const AWAITING_PHASES = new Set(["gate held", "handed off"]);

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}recovery/`);
}

function fixtureFile(): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${RECOVERY_FIXTURE.name}`);
}

function ledgerFile(): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${RECOVERY_FIXTURE.ledger}`);
}

function codeOf(error: FileSystemError | Error): string {
  return error instanceof FileSystemError ? error.code : error.message;
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

/** Polls a native condition with a bound; running out is a failure, never evidence. */
async function eventually(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await check()) {
      return true;
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 50);
    });
  }

  return check();
}

/** The share cache, read from native persistence. A batch that vanishes mid-listing is skipped natively. */
async function batches(): Promise<Array<ShareBatchRecord>> {
  return SharingTestHooks.listBatches();
}

function find(list: Array<ShareBatchRecord>, id: string): ShareBatchRecord | undefined {
  return list.find((record) => record.id === id);
}

async function batchGone(id: string): Promise<boolean> {
  return find(await batches(), id) === undefined;
}

/** `true` when `value` lies in `[low, high]`, allowing 1 ms for iOS's seconds-based record. */
function within(value: number | undefined, low: number, high: number): boolean {
  return value !== undefined && value >= low - 1 && value <= high + 1;
}

function describeBatch(record: ShareBatchRecord | undefined): string {
  return record === undefined ? "removed" : record.state;
}

export function summaryOf(record: RecoveryRecord): string {
  if (!record.done) {
    return "pending";
  }

  const failed = record.checks.filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

/** Tracks one share's settlements and any progress delivered after it settled. */
function startShare(file: File, signal?: AbortSignal) {
  const state = { settlements: 0, result: "pending", lateProgress: 0, settled: false };

  const done = (async () => {
    try {
      const outcome = await Sharing.share(file, {
        signal,
        onProgress: () => {
          if (state.settled) {
            state.lateProgress += 1;
          }
        },
      });

      state.result = outcome.outcome;
    } catch (error) {
      state.result = error instanceof Error ? codeOf(error) : String(error);
    }

    state.settlements += 1;
    state.settled = true;
  })();

  return { state, done };
}

/** Example-only driver. Every change is written to the ledger before listeners are told. */
export class SharingRecoveryChecks {
  private records: Array<RecoveryRecord> = [];
  private staging: Array<StagingRow> = [];
  private listeners = new Set<() => void>();
  private retry: {
    record: RecoveryRecord;
    old: ReturnType<typeof startShare>;
    next: ReturnType<typeof startShare>;
    before: Array<string>;
  } | null = null;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<RecoveryRecord> {
    return this.records;
  }

  getStaging(): Array<StagingRow> {
    return this.staging;
  }

  /** `hold: <state>[ <stage>]`, read live from the native hold. */
  holdLine(): string {
    const status = SharingTestHooks.holdStatus;

    return status.stage === undefined
      ? `hold: ${status.state}`
      : `hold: ${status.state} ${status.stage}`;
  }

  awaitingInspection(): boolean {
    return this.records.some((record) => AWAITING_PHASES.has(record.phase));
  }

  retryWaitingForRelease(): boolean {
    return this.retry !== null;
  }

  /** `pending` while a record is open, `ok` when every record is ok, otherwise `fail`. */
  /**
   * The newest record as one header line, `recovery latest: <scenario>/<n> <phase> <summary>`, so a
   * flow can gate on the last action's outcome without scrolling the results list.
   */
  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "recovery latest: none"
      : `recovery latest: ${record.scenario}/${record.entry} ${record.phase} ${summaryOf(record)}`;
  }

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
    await ledgerFile().writeText(JSON.stringify({ version: 1, records: this.records }));

    for (const listener of this.listeners) {
      listener();
    }
  }

  private add(scenario: RecoveryScenario, patch: Partial<RecoveryRecord>): RecoveryRecord {
    const entry = this.records.filter((record) => record.scenario === scenario).length + 1;

    const record: RecoveryRecord = {
      scenario,
      entry,
      phase: "starting",
      batchId: "none",
      startedAt: Date.now(),
      readyAt: 0,
      done: false,
      checks: [],
      ...patch,
    };

    // Append at the bottom so rows recorded earlier never move.
    this.records = [...this.records, record];

    return record;
  }

  private update(record: RecoveryRecord, patch: Partial<RecoveryRecord>): RecoveryRecord {
    const updated = { ...record, ...patch };
    this.records = this.records.map((candidate) =>
      candidate.scenario === record.scenario && candidate.entry === record.entry
        ? updated
        : candidate,
    );

    return updated;
  }

  /** Idempotent: writes the source only when it differs, and loads the ledger if present. */
  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();

    if (!file.exists || (await file.text()) !== RECOVERY_FIXTURE.text) {
      await file.writeText(RECOVERY_FIXTURE.text);
    }

    const ledger = ledgerFile();

    if (ledger.exists) {
      const parsed = parse(ledgerSchema, JSON.parse(await ledger.text()));
      this.records = parsed.records ?? [];
    } else {
      this.records = [];
    }

    for (const listener of this.listeners) {
      listener();
    }

    return [
      `recovery fixture ready: ${String(file.exists && file.size === RECOVERY_FIXTURE.size)}`,
      `recovery ledger records: ${this.records.length}`,
    ];
  }

  /** (a) Park the next share before its first read, for a kill mid-preparation. */
  async runPreparation(): Promise<void> {
    await this.runKillHold("preparation", "before-first-read");
  }

  /** (b) Park the next share with an armed record, for a kill before persisted presentation. */
  async runArmed(): Promise<void> {
    await this.runKillHold("armed", "before-presentation");
  }

  private async runKillHold(
    scenario: "preparation" | "armed",
    stage: "before-first-read" | "before-presentation",
  ): Promise<void> {
    let record = this.add(scenario, {});
    await this.save();

    try {
      SharingTestHooks.holdNextShare(stage, KILL_HOLD_TIMEOUT_MS);
    } catch (error) {
      record = this.update(record, {
        phase: `error: ${error instanceof Error ? codeOf(error) : String(error)}`,
        done: true,
      });
      await this.save();

      return;
    }

    // Never awaited: the kill ends this request. A settlement before the kill is recorded.
    const share = startShare(fixtureFile());
    void share.done.then(async () => {
      if (!AWAITING_PHASES.has(record.phase)) {
        return;
      }

      record = this.update(record, { phase: `settled before kill: ${share.state.result}` });
      await this.save();
    });

    try {
      const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
      const list = await batches();
      const expectedState = scenario === "preparation" ? "preparing" : "armed";
      record = this.update(record, {
        phase: "gate held",
        batchId: held.batchId ?? "none",
        readyAt: Date.now(),
        checks: [
          {
            field: "record at hold",
            actual: describeBatch(find(list, held.batchId ?? "")),
            expected: expectedState,
          },
        ],
      });
    } catch (error) {
      SharingTestHooks.reset();
      record = this.update(record, {
        phase: `error: ${error instanceof Error ? codeOf(error) : String(error)}`,
        done: true,
      });
    }

    await this.save();
  }

  /** (c) Share and let the flow hand off; the batch id is the one new batch afterwards. */
  async runHandoff(): Promise<void> {
    const record = this.add("handoff", {});
    await this.save();
    const before = new Set((await batches()).map((batch) => batch.id));
    const share = startShare(fixtureFile());
    await share.done;
    const added = (await batches()).filter((batch) => !before.has(batch.id));
    const batchId = added.length === 1 ? added[0].id : "none";
    const handedOff = share.state.result === "handed-off";

    this.update(record, {
      phase: handedOff ? "handed off" : share.state.result,
      batchId,
      readyAt: Date.now(),
      providerUri:
        Platform.OS === "android" && batchId !== "none"
          ? `content://${APP_ID}.nitrofilemanager.sharing/sharing/${batchId}/0/${RECOVERY_FIXTURE.name}`
          : undefined,
      done: !handedOff,
      checks: [
        { field: "result", actual: share.state.result, expected: "handed-off" },
        { field: "new batches", actual: String(added.length), expected: "1" },
      ],
    });
    await this.save();
  }

  /**
   * After the flow's kill and relaunch: read each waiting record's batch, run one gated
   * recovery share (whose production sweep reconciles them), then read them again.
   */
  async inspectAfterRelaunch(): Promise<void> {
    const waiting = this.records.filter((record) => AWAITING_PHASES.has(record.phase));
    const relaunched = SharingTestHooks.holdStatus.state !== "held";
    const beforeSweep = await batches();
    this.staging = [...this.staging, snapshot("before recovery sweep", beforeSweep)];

    const recovery = this.add("recovery", {});
    await this.save();

    const outcome = await this.recoveryShare();
    this.staging = [...this.staging, snapshot("after recovery sweep", outcome.atHold)];

    this.update(recovery, {
      phase: "inspected",
      batchId: outcome.batchId,
      readyAt: outcome.heldAt,
      done: true,
      checks: [
        { field: "result", actual: outcome.result, expected: "cancelled" },
        { field: "settlements", actual: String(outcome.settlements), expected: "1" },
        { field: "record at hold", actual: outcome.recordAtHold, expected: "preparing" },
        { field: "own staging removed", actual: String(outcome.removed), expected: "true" },
        {
          field: "presentation held after",
          actual: String(outcome.presentationHeld),
          expected: "false",
        },
      ],
    });

    for (const record of waiting) {
      const before = find(beforeSweep, record.batchId);
      const after = find(outcome.atHold, record.batchId);

      const checks: Array<RecoveryCheck> = [
        ...record.checks,
        { field: "relaunched", actual: String(relaunched), expected: "true" },
        {
          field: "pinned after relaunch",
          actual: String(before?.pinned ?? false),
          expected: "false",
        },
      ];

      if (record.scenario === "preparation") {
        checks.push(
          { field: "record after relaunch", actual: describeBatch(before), expected: "preparing" },
          { field: "record after sweep", actual: describeBatch(after), expected: "removed" },
        );
      } else if (record.scenario === "armed") {
        checks.push(
          { field: "record after relaunch", actual: describeBatch(before), expected: "armed" },
          { field: "record after sweep", actual: describeBatch(after), expected: "presented" },
          {
            field: "fresh grace",
            actual: String(
              within(
                after?.expiresAt,
                outcome.startedAt + LIFETIME_MS,
                outcome.heldAt + LIFETIME_MS,
              ),
            ),
            expected: "true",
          },
          { field: "items retained", actual: String(after?.itemCount ?? 0), expected: "1" },
        );
      } else {
        checks.push(
          { field: "record after relaunch", actual: describeBatch(before), expected: "presented" },
          {
            field: "expiry from presentation",
            actual: String(
              within(
                before?.expiresAt,
                record.startedAt + LIFETIME_MS,
                record.readyAt + LIFETIME_MS,
              ),
            ),
            expected: "true",
          },
          { field: "record after sweep", actual: describeBatch(after), expected: "presented" },
          {
            field: "expiry unchanged by sweep",
            actual: String(after !== undefined && after.expiresAt === before?.expiresAt),
            expected: "true",
          },
          { field: "items retained", actual: String(after?.itemCount ?? 0), expected: "1" },
        );
      }

      this.update(record, { phase: "inspected", done: true, checks });
    }

    await this.save();
  }

  /** A gated share of the fixture: its production sweep runs before the hold; then abort. */
  private async recoveryShare() {
    const startedAt = Date.now();
    const controller = new AbortController();
    let result: string;
    let settlements = 0;
    let batchId = "none";
    let atHold: Array<ShareBatchRecord> = [];
    let heldAt = startedAt;

    try {
      SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT_MS);
      const share = startShare(fixtureFile(), controller.signal);

      try {
        const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
        heldAt = Date.now();
        batchId = held.batchId ?? "none";
        atHold = await batches();
        controller.abort();
        await share.done;
      } finally {
        SharingTestHooks.releaseHold();
      }

      result = share.state.result;
      settlements = share.state.settlements;
    } catch (error) {
      SharingTestHooks.reset();
      result = `error: ${error instanceof Error ? codeOf(error) : String(error)}`;
    }

    return {
      startedAt,
      heldAt,
      batchId,
      atHold,
      result,
      settlements,
      recordAtHold: describeBatch(find(atHold, batchId)),
      removed: batchId !== "none" && (await eventually(() => batchGone(batchId), CLEANUP_WAIT_MS)),
      presentationHeld: !(await eventually(async () => !(await presentationHeld()), 2000)),
    };
  }

  /** (d) Seeded batches and the production sweep with an injected clock 25 hours ahead. */
  async runSweep(): Promise<void> {
    const record = this.add("sweep", {});
    await this.save();
    const now = Date.now();
    const sweepAt = now + 25 * HOUR;
    const seeded: Array<string> = [];
    const checks: Array<RecoveryCheck> = [];
    const controller = new AbortController();

    try {
      // The pinned seed is written first: the held share's own wall-clock sweep runs
      // before its hold and must not see the abandoned seeds.
      const pinned = await SharingTestHooks.seedBatch("presented", now + LIFETIME_MS);
      seeded.push(pinned);
      const pinnedUri = find(await batches(), pinned)?.uri ?? "";
      SharingTestHooks.holdNextShare("before-first-read", HOLD_TIMEOUT_MS);

      const share = startShare(
        FileSystem.createFile(`${pinnedUri}0/seeded.txt`),
        controller.signal,
      );

      let shareBatch = "none";

      try {
        shareBatch = (await SharingTestHooks.awaitHold(AWAIT_HOLD_MS)).batchId ?? "none";
        const fresh = await SharingTestHooks.seedBatch("presented", now + 26 * HOUR);
        const expired = await SharingTestHooks.seedBatch("presented", now + LIFETIME_MS);
        const armed = await SharingTestHooks.seedBatch("armed");
        const preparing = await SharingTestHooks.seedBatch("preparing");
        const unrecorded = await SharingTestHooks.seedBatch("unrecorded");
        seeded.push(fresh, expired, armed, preparing, unrecorded);
        const beforeSweep = await batches();
        await SharingTestHooks.sweep(sweepAt);
        const after = await batches();
        this.staging = [
          ...this.staging,
          snapshot("before clocked sweep", beforeSweep),
          snapshot("after clocked sweep", after),
        ];

        checks.push(
          { field: "fresh", actual: describeBatch(find(after, fresh)), expected: "presented" },
          {
            field: "expired unpinned",
            actual: describeBatch(find(after, expired)),
            expected: "removed",
          },
          {
            field: "preparing",
            actual: describeBatch(find(after, preparing)),
            expected: "removed",
          },
          {
            field: "unrecorded",
            actual: describeBatch(find(after, unrecorded)),
            expected: "removed",
          },
          { field: "armed", actual: describeBatch(find(after, armed)), expected: "presented" },
          {
            field: "armed renewed to clock + 24h",
            actual: String(
              within(find(after, armed)?.expiresAt, sweepAt + LIFETIME_MS, sweepAt + LIFETIME_MS),
            ),
            expected: "true",
          },
          {
            field: "expired pinned",
            actual: describeBatch(find(after, pinned)),
            expected: "presented",
          },
          {
            field: "pinned while shared",
            actual: String(find(after, pinned)?.pinned),
            expected: "true",
          },
          {
            field: "held share batch",
            actual: describeBatch(find(after, shareBatch)),
            expected: "preparing",
          },
        );
        controller.abort();
        await share.done;
      } finally {
        SharingTestHooks.releaseHold();
      }

      const unpinned = await eventually(
        async () => find(await batches(), pinned)?.pinned === false,
        CLEANUP_WAIT_MS,
      );

      await SharingTestHooks.sweep(sweepAt);
      checks.push(
        { field: "share result", actual: share.state.result, expected: "cancelled" },
        {
          field: "share staging removed",
          actual: String(await eventually(() => batchGone(shareBatch), CLEANUP_WAIT_MS)),
          expected: "true",
        },
        { field: "unpinned after release", actual: String(unpinned), expected: "true" },
        {
          field: "expired after unpin",
          actual: describeBatch(find(await batches(), pinned)),
          expected: "removed",
        },
      );
    } catch (error) {
      SharingTestHooks.reset();
      checks.push({
        field: "error",
        actual: error instanceof Error ? codeOf(error) : String(error),
        expected: "none",
      });
    }

    // Remove whatever this scenario seeded and the sweep kept.
    const remaining = await batches();

    for (const id of seeded) {
      const batch = find(remaining, id);

      if (batch !== undefined) {
        await FileSystem.createDirectory(batch.uri).remove();
      }
    }

    this.update(record, { phase: "inspected", readyAt: Date.now(), done: true, checks });
    await this.save();
  }

  /**
   * (e, AS-6) Abort a held preparation, retry at once while the old worker is parked. The
   * retry presents; the flow dismisses it, then taps **Release old hold**.
   */
  async runRetry(): Promise<void> {
    let record = this.add("retry", {});
    await this.save();
    const controller = new AbortController();

    try {
      SharingTestHooks.holdNextShare("before-first-read", KILL_HOLD_TIMEOUT_MS);
    } catch (error) {
      this.update(record, {
        phase: `error: ${error instanceof Error ? codeOf(error) : String(error)}`,
        done: true,
      });
      await this.save();

      return;
    }

    const old = startShare(fixtureFile(), controller.signal);

    try {
      const held = await SharingTestHooks.awaitHold(AWAIT_HOLD_MS);
      const abortedAt = Date.now();
      controller.abort();
      await old.done;
      const promptMs = Date.now() - abortedAt;
      const gateFree = await eventually(async () => !(await presentationHeld()), 2000);
      const before = (await batches()).map((batch) => batch.id);
      record = this.update(record, {
        phase: "retry presenting",
        batchId: held.batchId ?? "none",
        readyAt: Date.now(),
        checks: [
          { field: "old result", actual: old.state.result, expected: "cancelled" },
          {
            field: "old rejected while held",
            actual: String(SharingTestHooks.holdStatus.state === "held"),
            expected: "true",
          },
          {
            field: "abort to rejection under 1 s",
            actual: String(promptMs < 1000),
            expected: "true",
          },
          { field: "gate free after abort", actual: String(gateFree), expected: "true" },
        ],
      });
      const next = startShare(fixtureFile());
      this.retry = { record, old, next, before };
      await this.save();
      await next.done;
      record = this.update(record, { phase: "retry settled" });
      this.retry = { record, old, next, before };
    } catch (error) {
      SharingTestHooks.reset();
      this.update(record, {
        phase: `error: ${error instanceof Error ? codeOf(error) : String(error)}`,
        done: true,
      });
      this.retry = null;
    }

    await this.save();
  }

  /** (e, AS-6) Release the parked old worker after the retry settled, then check isolation. */
  async releaseRetry(): Promise<void> {
    const retry = this.retry;

    if (retry === null) {
      return;
    }

    const retrySettledFirst = retry.next.state.settled;
    await retry.next.done;
    const added = (await batches()).filter((batch) => !retry.before.includes(batch.id));
    const retryBatch = added.length === 1 ? added[0].id : "none";
    SharingTestHooks.releaseHold();
    const oldRemoved = await eventually(() => batchGone(retry.record.batchId), CLEANUP_WAIT_MS);
    const list = await batches();

    this.update(retry.record, {
      phase: "inspected",
      done: true,
      checks: [
        ...retry.record.checks,
        {
          field: "retry settled before release",
          actual: String(retrySettledFirst),
          expected: "true",
        },
        { field: "retry result", actual: retry.next.state.result, expected: "dismissed" },
        { field: "retry settlements", actual: String(retry.next.state.settlements), expected: "1" },
        {
          field: "retry batch",
          actual: describeBatch(find(list, retryBatch)),
          expected: "presented",
        },
        { field: "old staging removed", actual: String(oldRemoved), expected: "true" },
        { field: "old settlements", actual: String(retry.old.state.settlements), expected: "1" },
        { field: "old late progress", actual: String(retry.old.state.lateProgress), expected: "0" },
        {
          field: "presentation held after",
          actual: String(await presentationHeld()),
          expected: "false",
        },
      ],
    });
    this.retry = null;
    await this.save();
  }

  /** Release any hold and remove the owned folder, ledger included. */
  async cleanup(): Promise<Array<string>> {
    SharingTestHooks.reset();
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });
    this.records = [];
    this.staging = [];
    this.retry = null;

    return [`recovery cleanup done: ${String(!directory.exists)}`];
  }
}

function snapshot(label: string, list: Array<ShareBatchRecord>): StagingRow {
  return {
    label,
    batches: list.map(
      (batch) =>
        `${batch.id} ${batch.state}${batch.pinned ? " pinned" : ""} items ${batch.itemCount}`,
    ),
  };
}

export const recoveryChecks = new SharingRecoveryChecks();
