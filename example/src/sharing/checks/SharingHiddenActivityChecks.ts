import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareOptions } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/**
 * AS-23 hidden-activity driver (iOS). Shares one owned text file without awaiting it, once with
 * nothing excluded and once with Copy in `ios.excludedActivityTypes`, so the flow can read the
 * real share sheet each time: Copy offered, then hidden. That the sheet hides it is the OS fact the
 * flow reads. The driver owns what it can prove: the request settles
 * `dismissed` once the flow closes the sheet, and the presentation gate is released. Android
 * ignores the option, so both shares there show the same chooser.
 *
 * Expected values are constants, never library output. Records append oldest first.
 */

/**
 * Copy, which the iOS sheet offers for a text file when nothing is excluded. Print is not offered
 * for one (live check, iPhone 18 Pro simulator, iOS 27.2, December 9, 2026).
 */
export const EXCLUDED_ACTIVITY_TYPES = ["com.apple.UIKit.activity.CopyToPasteboard"] as const;

const FIXTURE_TEXT = "AS-23 excluded activities fixture.\nSecond line.\n";

export const HIDDEN_ACTIVITY_FIXTURE = {
  name: "hidden-activities.txt",
  text: FIXTURE_TEXT,
  size: FIXTURE_TEXT.length,
} as const;

/** How long a settled record waits for the presentation gate to be released. */
const RELEASE_TIMEOUT_MS = 3000;

export type HiddenActivityKind = "baseline" | "excluded";

export type HiddenActivityCheck = { field: string; actual: string; expected: string };

export type HiddenActivityRecord = {
  entry: number;
  kind: HiddenActivityKind;
  /** `presenting…` until settled, then `dismissed`, `handed-off` or `rejected: <code>`. */
  result: string;
  activity: string;
  presentationHeldAfter: boolean;
  final: boolean;
};

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}hidden-activities/`);
}

function fixtureFile(): File {
  return FileSystem.file(`${fixtureDirectory().uri}${HIDDEN_ACTIVITY_FIXTURE.name}`);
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

/** Polled, as in the AS-3 driver: the gate can be released a moment after settlement. */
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

function optionsOf(kind: HiddenActivityKind): ShareOptions {
  return kind === "excluded"
    ? { ios: { excludedActivityTypes: [...EXCLUDED_ACTIVITY_TYPES] } }
    : {};
}

export function checksOf(record: HiddenActivityRecord): Array<HiddenActivityCheck> {
  return [
    { field: "result", actual: record.result, expected: "dismissed" },
    {
      field: "presentation held after",
      actual: String(record.presentationHeldAfter),
      expected: "false",
    },
  ];
}

export function summaryOf(record: HiddenActivityRecord): string {
  if (!record.final) {
    return "pending";
  }

  const failed = checksOf(record).filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

const emptyRecord = (entry: number, kind: HiddenActivityKind): HiddenActivityRecord => ({
  entry,
  kind,
  result: "presenting…",
  activity: "none",
  presentationHeldAfter: true,
  final: false,
});

/** Example-only driver. Settlement is applied out of band through `subscribe`. */
export class SharingHiddenActivityChecks {
  private records: Array<HiddenActivityRecord> = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<HiddenActivityRecord> {
    return this.records;
  }

  hasPending(): boolean {
    return this.records.some((record) => !record.final);
  }

  /** `hidden latest: <n> <kind> <result> <summary>`, the newest record as one header line. */
  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "hidden latest: none"
      : `hidden latest: ${String(record.entry)} ${record.kind} ${record.result} ${summaryOf(record)}`;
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

  private patch(entry: number, patch: Partial<HiddenActivityRecord>) {
    this.records = this.records.map((record) =>
      record.entry === entry ? { ...record, ...patch } : record,
    );
    this.emit();
  }

  /** Idempotent: creates the folder if missing and rewrites the fixture. */
  async prepare(): Promise<string> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const file = fixtureFile();
    await file.writeText(HIDDEN_ACTIVITY_FIXTURE.text);

    return `hidden fixture ready: ${String(file.size === HIDDEN_ACTIVITY_FIXTURE.size)}`;
  }

  /** Removes the owned `cache/hidden-activities/` folder. */
  async cleanup(): Promise<void> {
    await fixtureDirectory().remove({ idempotent: true });
  }

  /** Fires one share without awaiting it; its record updates once it settles. */
  start(kind: HiddenActivityKind): void {
    const entry = this.records.length + 1;
    this.records = [...this.records, emptyRecord(entry, kind)];
    this.emit();

    const settle = async (patch: Partial<HiddenActivityRecord>) => {
      this.patch(entry, patch);
      this.patch(entry, { presentationHeldAfter: await presentationReleased(), final: true });
    };

    Sharing.share(fixtureFile(), optionsOf(kind)).then(
      (outcome) =>
        settle({
          result: outcome.outcome === "dismissed" ? "dismissed" : "handed-off",
          activity: outcome.activity ?? "none",
        }),
      (cause: unknown) => settle({ result: `rejected: ${codeOf(cause)}` }),
    );
  }
}

export const hiddenActivityChecks = new SharingHiddenActivityChecks();
