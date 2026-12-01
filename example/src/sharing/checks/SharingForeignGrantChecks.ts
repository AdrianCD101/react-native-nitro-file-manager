import { FileSystem, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";
import {
  array,
  boolean,
  check,
  integer,
  literal,
  minValue,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  safeParse,
  string,
  union,
} from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks, SharingTestHooks } from "../../../../test-hooks/testing";
import type { ShareBatchRecord } from "../../../../test-hooks/testing";

/**
 * SH12 Android driver. The chooser target is a separately installed APK with a different
 * Android UID. The foreign app stores only the provider URI when it receives the share and reads it
 * after this host process is killed with `adb shell am kill`; this driver records the host identity
 * before and after that real process replacement.
 */

const SOURCE_NAME = "foreign-grant.txt";

const SOURCE_TEXT = "T-40 foreign recipient read after host restart 20261002\n";

const HOST_PACKAGE = "com.nitrofilemanagerexample";

const RECEIVER_PACKAGE = "com.nitrofilemanagerqa.receiver";

const RECEIVER_ACTIVITY = `${RECEIVER_PACKAGE}/.MainActivity`;

const EXPECTED_SIZE = 56;

const EXPECTED_SHA256 = "2ca0faea47c5921cc9bb1d01a5d4a2c9ca10b48651e8f6f64b4da6516ab885a0";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const phaseSchema = picklist(["idle", "sharing", "handed-off", "restarted", "verified", "failed"]);

const canonicalBatchIdSchema = pipe(string(), regex(UUID_PATTERN));

const batchIdSchema = union([literal("none"), canonicalBatchIdSchema]);

const identitySchema = object({
  id: string(),
  pid: pipe(number(), integer(), minValue(0)),
});

const foreignLedgerSchema = pipe(
  object({
    version: literal(1),
    phase: phaseSchema,
    hostBefore: identitySchema,
    hostAfter: optional(identitySchema),
    result: string(),
    activity: string(),
    batchId: batchIdSchema,
    providerUri: string(),
    expectedSize: literal(EXPECTED_SIZE),
    expectedSha256: literal(EXPECTED_SHA256),
    sourceIntact: boolean(),
    batchAfterRestart: string(),
    cleanupBatches: number(),
    preShareBatchIds: array(canonicalBatchIdSchema),
    recoveryBatchIds: array(canonicalBatchIdSchema),
    recoveryBlocked: boolean(),
  }),
  check(
    (record) =>
      (record.batchId === "none" && record.providerUri === "none") ||
      (record.batchId !== "none" && record.providerUri === providerUri(record.batchId)),
    "The ledger provider URI does not belong to its batch.",
  ),
  check(
    (record) => record.phase !== "sharing" || record.batchId === "none",
    "An in-flight share cannot claim a saved batch.",
  ),
  check(
    (record) =>
      !["handed-off", "restarted", "verified"].includes(record.phase) || record.batchId !== "none",
    "A completed phase must name its owned batch.",
  ),
  check((record) => {
    const idleIdentity = record.hostBefore.id === "" && record.hostBefore.pid === 0;
    const liveIdentity = UUID_PATTERN.test(record.hostBefore.id) && record.hostBefore.pid > 0;

    const afterIdentity =
      record.hostAfter === undefined ||
      (UUID_PATTERN.test(record.hostAfter.id) && record.hostAfter.pid > 0);

    return (record.phase === "idle" ? idleIdentity : liveIdentity) && afterIdentity;
  }, "The ledger native process identity is not canonical."),
);

export type ForeignGrantRecord = InferOutput<typeof foreignLedgerSchema>;

const initial = (): ForeignGrantRecord => ({
  version: 1,
  phase: "idle",
  hostBefore: { id: "", pid: 0 },
  result: "none",
  activity: "none",
  batchId: "none",
  providerUri: "none",
  expectedSize: EXPECTED_SIZE,
  expectedSha256: EXPECTED_SHA256,
  sourceIntact: false,
  batchAfterRestart: "none",
  cleanupBatches: -1,
  preShareBatchIds: [],
  recoveryBatchIds: [],
  recoveryBlocked: false,
});

function directory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}foreign-grant/`);
}

function source(): File {
  return FileSystem.createFile(`${directory().uri}${SOURCE_NAME}`);
}

function ledger(): File {
  return FileSystem.createFile(`${directory().uri}ledger.json`);
}

function providerUri(batchId: string): string {
  return `content://${HOST_PACKAGE}.nitrofilemanager.sharing/sharing/${batchId}/0/${SOURCE_NAME}`;
}

function summary(record: ForeignGrantRecord): string {
  if (record.phase === "idle") {
    return "idle";
  }

  if (record.phase === "failed") {
    return `fail: ${record.result}`;
  }

  if (record.phase === "verified") {
    return "ok";
  }

  return "pending";
}

function batch(list: Array<ShareBatchRecord>, id: string): ShareBatchRecord | undefined {
  return list.find((candidate) => candidate.id === id);
}

async function settledBatches(before: Array<ShareBatchRecord>): Promise<Array<ShareBatchRecord>> {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const after = await SharingTestHooks.listBatches();

    if (after.some((candidate) => !before.some((old) => old.id === candidate.id))) {
      return after;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  }

  return SharingTestHooks.listBatches();
}

export const foreignGrantFixture = {
  name: SOURCE_NAME,
  text: SOURCE_TEXT,
  size: SOURCE_TEXT.length,
  receiverPackage: RECEIVER_PACKAGE,
} as const;

export class SharingForeignGrantChecks {
  private listeners = new Set<() => void>();
  private record = initial();
  private busy = false;
  private ledgerInvalid = false;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  getRecord(): ForeignGrantRecord {
    return this.record;
  }

  latestLine(): string {
    return `foreign latest: ${this.record.phase} ${summary(this.record)}`;
  }

  summary(): string {
    return summary(this.record);
  }

  canCleanup(): boolean {
    return (
      !this.ledgerInvalid &&
      (this.record.phase === "verified" || this.record.phase === "failed") &&
      !this.record.recoveryBlocked &&
      this.record.recoveryBatchIds.length <= 1
    );
  }

  async prepare(): Promise<Array<string>> {
    this.ledgerInvalid = false;

    const dir = directory();

    if (!dir.exists) {
      dir.create();
    }

    const file = source();

    if (!file.exists || (await file.text()) !== SOURCE_TEXT) {
      await file.writeText(SOURCE_TEXT);
    }

    const savedLedger = ledger();

    if (savedLedger.exists) {
      try {
        const value: unknown = JSON.parse(await savedLedger.text());
        const parsed = safeParse(foreignLedgerSchema, value);

        if (!parsed.success) {
          this.ledgerInvalid = true;
          this.record = {
            ...initial(),
            phase: "failed",
            result: "invalid ledger; refusing cleanup",
          };
        } else {
          const recovered = await this.recoverInterruptedShare(parsed.output);
          this.record = recovered;

          if (recovered.phase !== parsed.output.phase) {
            await this.save();
          }
        }
      } catch {
        this.ledgerInvalid = true;
        this.record = { ...initial(), phase: "failed", result: "invalid ledger; refusing cleanup" };
      }
    }

    this.emit();

    return [
      `foreign fixture ready: ${String(file.exists && file.size === SOURCE_TEXT.length)}`,
      `foreign host package: ${HOST_PACKAGE}`,
      `foreign recipient package: ${RECEIVER_PACKAGE}`,
      `foreign recipient activity: ${RECEIVER_ACTIVITY}`,
      `foreign expected size: ${EXPECTED_SIZE}`,
      `foreign expected sha256: ${EXPECTED_SHA256}`,
    ];
  }

  private async recoverInterruptedShare(record: ForeignGrantRecord): Promise<ForeignGrantRecord> {
    if (record.phase !== "sharing" || record.batchId !== "none") {
      return record;
    }

    if (record.preShareBatchIds.length === 0) {
      return {
        ...record,
        phase: "failed",
        result: "interrupted share has no baseline; refusing cleanup",
        recoveryBlocked: true,
      };
    }

    const before = new Set(record.preShareBatchIds);

    const candidates = (await SharingTestHooks.listBatches()).filter(
      (candidate) => !before.has(candidate.id),
    );

    if (candidates.length !== 1) {
      return {
        ...record,
        phase: "failed",
        result:
          candidates.length === 0
            ? "interrupted share has no owned batch"
            : `interrupted share has ${String(candidates.length)} ambiguous batches; refusing cleanup`,
        recoveryBatchIds: candidates.map((candidate) => candidate.id),
        recoveryBlocked: candidates.length > 1,
      };
    }

    const candidate = candidates[0];

    if (candidate === undefined) {
      return {
        ...record,
        phase: "failed",
        result: "interrupted share has no owned batch; refusing cleanup",
        recoveryBlocked: true,
      };
    }

    const candidateId = safeParse(batchIdSchema, candidate.id);

    if (!candidateId.success || candidateId.output === "none") {
      return {
        ...record,
        phase: "failed",
        result: "interrupted share has an invalid owned batch id; refusing cleanup",
        recoveryBatchIds: [],
        recoveryBlocked: true,
      };
    }

    return {
      ...record,
      phase: "failed",
      result: "interrupted before handoff ledger save; exact batch retained for cleanup",
      batchId: candidateId.output,
      providerUri: providerUri(candidateId.output),
      recoveryBatchIds: [candidateId.output],
    };
  }

  async reset(): Promise<void> {
    return this.exclusive(() => this.resetImpl());
  }

  private async resetImpl(): Promise<void> {
    if (this.ledgerInvalid) {
      this.record = { ...this.record, phase: "failed", result: "invalid ledger; refusing cleanup" };
      this.emit();

      return;
    }

    if (this.record.phase === "sharing") {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "interrupted share must be recovered before reset",
      };
      await this.save();

      return;
    }

    if (this.record.recoveryBlocked || this.record.recoveryBatchIds.length > 1) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "ambiguous owned batches; refusing cleanup",
      };
      await this.save();

      return;
    }

    if ((await this.removeOwnedBatch(this.record)) !== 0) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "cannot reset while the owned batch is pinned",
      };
      await this.save();

      return;
    }

    await directory().remove({ idempotent: true });
    await ledger().remove({ idempotent: true });
    const dir = directory();

    if (!dir.exists) {
      dir.create();
    }

    await source().writeText(SOURCE_TEXT);
    this.record = initial();
    this.emit();
  }

  async shareToForeignRecipient(): Promise<void> {
    return this.exclusive(() => this.shareToForeignRecipientImpl());
  }

  private async shareToForeignRecipientImpl(): Promise<void> {
    if (this.ledgerInvalid) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "invalid ledger; refusing a new share",
      };
      this.emit();

      return;
    }

    if (this.record.phase !== "idle") {
      this.record = { ...this.record, phase: "failed", result: "start a new run before sharing" };
      await this.save();

      return;
    }

    const file = source();
    const hostBefore = PickerTestHooks.nativeProcess;
    const before = await SharingTestHooks.listBatches();
    this.record = {
      ...initial(),
      phase: "sharing",
      hostBefore,
      expectedSize: EXPECTED_SIZE,
      expectedSha256: EXPECTED_SHA256,
      preShareBatchIds: before.map((candidate) => candidate.id),
      recoveryBlocked: false,
    };

    await this.save();

    let result: ShareResult | undefined;

    try {
      result = await Sharing.share(file);
    } catch (error) {
      const recovered = await this.recoverInterruptedShare(this.record);
      const message = error instanceof Error ? error.message : "share failed";
      this.record = { ...recovered, result: `${message}; ${recovered.result}` };
      await this.save();

      return;
    }

    const after = await settledBatches(before);
    const added = after.filter((candidate) => !before.some((old) => old.id === candidate.id));
    const selected = added.length === 1 ? added[0] : undefined;

    const selectedId =
      selected === undefined
        ? safeParse(batchIdSchema, "none")
        : safeParse(batchIdSchema, selected.id);

    const sourceIntact =
      file.exists && file.size === EXPECTED_SIZE && (await file.hash("sha256")) === EXPECTED_SHA256;

    if (!selectedId.success || selectedId.output === "none") {
      this.record = {
        ...this.record,
        phase: "failed",
        result:
          result.outcome === "handed-off"
            ? `handoff produced ${String(added.length)} owned batch records; refusing cleanup`
            : result.outcome,
        activity: result.activity ?? "none",
        sourceIntact,
        recoveryBatchIds: [],
        recoveryBlocked: result.outcome === "handed-off" || added.length > 0,
      };
      await this.save();

      return;
    }

    const batchId = selectedId.output;

    const owned = {
      batchId,
      providerUri: providerUri(batchId),
      recoveryBatchIds: [batchId],
      activity: result.activity ?? "none",
      sourceIntact,
    };

    if (result.outcome !== "handed-off" || result.activity !== RECEIVER_ACTIVITY) {
      this.record = {
        ...this.record,
        ...owned,
        phase: "failed",
        result:
          result.outcome !== "handed-off"
            ? result.outcome
            : `unexpected chooser activity: ${result.activity ?? "none"}`,
      };
      await this.save();

      return;
    }

    this.record = {
      ...this.record,
      phase: "handed-off",
      result: result.outcome,
      ...owned,
      recoveryBatchIds: [],
    };

    await this.save();
  }

  async confirmHostRestart(): Promise<void> {
    return this.exclusive(() => this.confirmHostRestartImpl());
  }

  private async confirmHostRestartImpl(): Promise<void> {
    if (this.ledgerInvalid) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "invalid ledger; refusing restart confirmation",
      };
      this.emit();

      return;
    }

    const current = PickerTestHooks.nativeProcess;
    const record = this.record;

    if (
      record.phase !== "handed-off" ||
      record.activity !== RECEIVER_ACTIVITY ||
      record.batchId === "none"
    ) {
      this.record = {
        ...record,
        phase: "failed",
        result: "confirm requires a saved foreign handoff",
      };
      await this.save();

      return;
    }

    const batches = await SharingTestHooks.listBatches();
    const kept = batch(batches, record.batchId);
    this.record = {
      ...record,
      phase: current.id !== record.hostBefore.id ? "restarted" : "failed",
      hostAfter: current,
      batchAfterRestart: kept === undefined ? "removed" : `${kept.state}/${kept.itemCount}`,
      result:
        current.id !== record.hostBefore.id
          ? record.result
          : "native process identity did not change",
    };
    await this.save();
  }

  async finalize(): Promise<void> {
    return this.exclusive(() => this.finalizeImpl());
  }

  private async finalizeImpl(): Promise<void> {
    if (this.ledgerInvalid) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "invalid ledger; refusing finalization",
      };
      this.emit();

      return;
    }

    const record = this.record;
    const file = source();
    const current = PickerTestHooks.nativeProcess;
    const batches = await SharingTestHooks.listBatches();
    const kept = batch(batches, record.batchId);

    const valid =
      record.phase === "restarted" &&
      record.hostAfter?.id === current.id &&
      record.hostAfter.pid === current.pid &&
      record.hostAfter.id !== record.hostBefore.id &&
      record.result === "handed-off" &&
      record.activity === RECEIVER_ACTIVITY &&
      record.batchId !== "none" &&
      kept?.state === "presented" &&
      file.exists &&
      file.size === record.expectedSize &&
      (await file.hash("sha256")) === record.expectedSha256;

    this.record = {
      ...record,
      phase: valid ? "verified" : "failed",
      result: valid
        ? "sender verified; receiver read must be hard-gated"
        : "sender-side final checks failed",
    };
    await this.save();
  }

  async cleanup(): Promise<void> {
    return this.exclusive(() => this.cleanupImpl());
  }

  private async cleanupImpl(): Promise<void> {
    if (this.ledgerInvalid) {
      this.record = { ...this.record, phase: "failed", result: "invalid ledger; refusing cleanup" };
      this.emit();

      return;
    }

    if (this.record.phase !== "verified" && this.record.phase !== "failed") {
      this.record = { ...this.record, phase: "failed", result: "cleanup requires a completed run" };
      await this.save();

      return;
    }

    if (this.record.recoveryBlocked || this.record.recoveryBatchIds.length > 1) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "owned batch identity is unresolved; refusing cleanup",
      };
      await this.save();

      return;
    }

    const remainingOwned = await this.removeOwnedBatch(this.record);

    if (remainingOwned !== 0) {
      this.record = {
        ...this.record,
        phase: "failed",
        result: "owned batch remains pinned or could not be removed",
      };
      await this.save();

      return;
    }

    await directory().remove({ idempotent: true });
    this.record = { ...initial(), cleanupBatches: 0, result: "cleaned" };
    await ledger().remove({ idempotent: true });
    this.emit();
  }

  /** Remove only the batch named by this driver's durable ledger; never sweep a peer's batch. */
  private async removeOwnedBatch(record: ForeignGrantRecord): Promise<number> {
    const ids =
      record.recoveryBatchIds.length > 0
        ? record.recoveryBatchIds
        : record.batchId === "none"
          ? []
          : [record.batchId];

    if (ids.length > 1) {
      return ids.length;
    }

    const id = ids[0];

    if (id === undefined || id === "none") {
      return 0;
    }

    const owned = (await SharingTestHooks.listBatches()).find((candidate) => candidate.id === id);

    if (owned === undefined) {
      return 0;
    }

    if (owned.pinned) {
      return 1;
    }

    await FileSystem.createDirectory(owned.uri).remove({ idempotent: true });

    return (await SharingTestHooks.listBatches()).some((candidate) => candidate.id === id) ? 1 : 0;
  }

  private async exclusive(action: () => Promise<void>): Promise<void> {
    if (this.busy) {
      return;
    }

    this.busy = true;

    try {
      await action();
    } finally {
      this.busy = false;
    }
  }

  private async save(): Promise<void> {
    await ledger().writeText(JSON.stringify(this.record));
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const foreignGrantChecks = new SharingForeignGrantChecks();
