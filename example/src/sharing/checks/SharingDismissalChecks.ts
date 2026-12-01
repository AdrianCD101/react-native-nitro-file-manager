import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/**
 * AS-3 / SH4 dismissal, Print cancellation and recovery driver.
 *
 * **Share for dismissal** fires `Sharing.share` of the owned `cache/dismissal/dismissal.pdf`
 * without awaiting it, so the sheet stays up while the person (or flow) dismisses it: an outside
 * tap or Print then Cancel on iOS, Back or a scrim tap on Android. The README (Sharing,
 * "Share files") says every one of those resolves `dismissed` with no activity, including backing
 * out of a chosen activity such as Print. **Share follow-up** is a later share of the same source
 * that must present and settle on its own record, handed off or dismissed.
 *
 * Each request owns its record. The settlement callback is bound to that record only, so a
 * double settlement or a settlement that lands on the wrong request shows up as a count other
 * than 1. `onProgress` events after the settlement are counted as late events. A short quiet
 * window after settlement lets late events arrive before the record is final; then the
 * presentation gate must read free within a bounded wait and the source is rehashed.
 *
 * Expected values are the constants below (sha256 computed independently with `python3 hashlib`), never
 * library output. Records append oldest first, so rows already on screen never move.
 */

/**
 * A minimal one-page PDF, ASCII bytes only. A PDF rather than plain text because iOS offers
 * Print in the share sheet only for printable items; a `.txt` source gets Copy and Save to Files
 * only (live check on the iPhone 17 Pro simulator, September 24, 2026).
 */
const FIXTURE_TEXT = [
  "%PDF-1.1",
  "1 0 obj",
  "<< /Type /Catalog /Pages 2 0 R >>",
  "endobj",
  "2 0 obj",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "endobj",
  "3 0 obj",
  "<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 300 144] /Contents 4 0 R >>",
  "endobj",
  "4 0 obj",
  "<< /Length 49 >>",
  "stream",
  "BT /F1 12 Tf 20 100 Td (AS-3 dismissal PDF) Tj ET",
  "endstream",
  "endobj",
  "trailer",
  "<< /Root 1 0 R >>",
  "%%EOF",
  "",
].join("\n");

export const DISMISSAL_FIXTURE = {
  name: "dismissal.pdf",
  text: FIXTURE_TEXT,
  // ASCII only, so byte length equals string length (350).
  size: FIXTURE_TEXT.length,
  hash: "73fde88ca46c9aed5b8da73726806331236493bc6448615db4264ccf67dea2fe",
} as const;

/** How long a settled record waits for late progress events before it is final. */
const QUIET_WINDOW_MS = 750;

export type DismissalKind = "dismissal" | "follow-up";

export type DismissalCheck = { field: string; actual: string; expected: string };

export type DismissalRecord = {
  /** Request number across the screen, 1-based. */
  entry: number;
  kind: DismissalKind;
  /** `presenting…` until settled, then `dismissed`, `handed-off` or `rejected: <code>`. */
  result: string;
  activity: string;
  settlements: number;
  lateProgressEvents: number;
  progressEvents: number;
  presentationHeldAfter: boolean;
  sourceIntact: boolean;
  /** Settled and past the quiet window, so its checks are meaningful. */
  final: boolean;
};

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}dismissal/`);
}

function fixtureFile(): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${DISMISSAL_FIXTURE.name}`);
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

async function sourceIntact(): Promise<boolean> {
  try {
    const file = fixtureFile();

    return file.exists && (await file.hash("sha256")) === DISMISSAL_FIXTURE.hash;
  } catch {
    return false;
  }
}

/** How long a settled record waits for the presentation gate to be released. */
const RELEASE_TIMEOUT_MS = 3000;

/**
 * The gate reading once the presentation is torn down, `true` if it is still held after
 * `RELEASE_TIMEOUT_MS`. On Android a handoff settles at the chooser's selection broadcast, while
 * the recipient is in front; the gate is released only when the host regains window focus
 * (`SharingResultFragment.releaseIfReturned`), and JS timers are paused until then. So the
 * reading is polled, not taken once (live check, Pixel_10 emulator, September 24, 2026).
 */
async function presentationReleased(): Promise<boolean> {
  const deadline = Date.now() + RELEASE_TIMEOUT_MS;

  while (await presentationHeld()) {
    if (Date.now() >= deadline) {
      return true;
    }

    await wait(100);
  }

  return false;
}

/** A dismissal must resolve `dismissed`; a follow-up may be handed off or dismissed. */
function expectedResult(record: DismissalRecord): string {
  if (record.kind === "dismissal") {
    return "dismissed";
  }

  return record.result === "handed-off" ? "handed-off" : "dismissed";
}

export function checksOf(record: DismissalRecord): Array<DismissalCheck> {
  const checks: Array<DismissalCheck> = [
    { field: "result", actual: record.result, expected: expectedResult(record) },
    { field: "settlements", actual: String(record.settlements), expected: "1" },
    { field: "late progress events", actual: String(record.lateProgressEvents), expected: "0" },
    {
      field: "presentation held after",
      actual: String(record.presentationHeldAfter),
      expected: "false",
    },
    { field: "source intact", actual: String(record.sourceIntact), expected: "true" },
  ];

  // README (Sharing): `activity` is undefined for a dismissal (Print then Cancel included).
  if (record.result !== "handed-off") {
    checks.push({ field: "activity", actual: record.activity, expected: "none" });
  }

  return checks;
}

export function summaryOf(record: DismissalRecord): string {
  if (!record.final) {
    return "pending";
  }

  const failed = checksOf(record).filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

const emptyRecord = (entry: number, kind: DismissalKind): DismissalRecord => ({
  entry,
  kind,
  result: "presenting…",
  activity: "none",
  settlements: 0,
  lateProgressEvents: 0,
  progressEvents: 0,
  presentationHeldAfter: true,
  sourceIntact: false,
  final: false,
});

/** Example-only driver. Settlement is applied out of band through `subscribe`. */
export class SharingDismissalChecks {
  private records: Array<DismissalRecord> = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<DismissalRecord> {
    return this.records;
  }

  hasPending(): boolean {
    return this.records.some((record) => !record.final);
  }

  /** `dismissal latest: <n> <result> <summary>`, the newest record as one header line. */
  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "dismissal latest: none"
      : `dismissal latest: ${String(record.entry)} ${record.result} ${summaryOf(record)}`;
  }

  /** `pending` while a request is unsettled or before the first record, `ok` when all are ok. */
  summaryAll(): string {
    if (this.records.length === 0 || this.hasPending()) {
      return "pending";
    }

    return this.records.every((record) => summaryOf(record) === "ok") ? "ok" : "fail";
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private find(entry: number): DismissalRecord | undefined {
    return this.records.find((record) => record.entry === entry);
  }

  private patch(entry: number, patch: Partial<DismissalRecord>) {
    this.records = this.records.map((record) =>
      record.entry === entry ? { ...record, ...patch } : record,
    );
    this.emit();
  }

  /** Idempotent: creates the folder if missing, rewrites the fixture and verifies its hash. */
  async prepare(): Promise<string> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();
    await file.writeText(DISMISSAL_FIXTURE.text);
    const ok = file.size === DISMISSAL_FIXTURE.size && (await sourceIntact());

    return `dismissal fixture ready: ${String(ok)}`;
  }

  /** Removes the owned `cache/dismissal/` folder. */
  async cleanup(): Promise<void> {
    await fixtureDirectory().remove({ idempotent: true });
  }

  /** Fires one share without awaiting it; its record updates once it settles. */
  start(kind: DismissalKind): void {
    const entry = this.records.length + 1;
    let settled = false;
    this.records = [...this.records, emptyRecord(entry, kind)];
    this.emit();

    const onProgress = () => {
      const record = this.find(entry);

      if (record === undefined) {
        return;
      }

      if (settled) {
        this.patch(entry, { lateProgressEvents: record.lateProgressEvents + 1 });
      } else {
        this.patch(entry, { progressEvents: record.progressEvents + 1 });
      }
    };

    const settle = async (patch: Partial<DismissalRecord>) => {
      // Mark settled first so a late progress event is counted during the quiet window.
      settled = true;
      const settlements = (this.find(entry)?.settlements ?? 0) + 1;
      this.patch(entry, { ...patch, settlements });
      await wait(QUIET_WINDOW_MS);
      this.patch(entry, {
        presentationHeldAfter: await presentationReleased(),
        sourceIntact: await sourceIntact(),
        final: true,
      });
    };

    const request: Promise<ShareResult> = Sharing.share(fixtureFile(), { onProgress });

    request.then(
      (outcome) =>
        settle({
          result: outcome.outcome === "dismissed" ? "dismissed" : "handed-off",
          activity: outcome.activity ?? "none",
        }),
      (cause: unknown) => settle({ result: `rejected: ${codeOf(cause)}` }),
    );
  }
}

export const dismissalChecks = new SharingDismissalChecks();
