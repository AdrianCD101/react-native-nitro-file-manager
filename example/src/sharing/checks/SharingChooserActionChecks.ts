import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

// AS-12 chooser actions, Android only. Copy is not offered: the chooser shows it only for a
// text-only preview, and the library always attaches a file.

export const CHOOSER_TEXT = "AS-12 clipboard text 4271";

export const CHOOSER_SUBJECT = "AS-12 subject";

const NOTE_TEXT = "AS-12 chooser actions fixture.\nSecond line for the shared text file.\n";

export const CHOOSER_FIXTURES = {
  text: {
    name: "chooser-note.txt",
    text: NOTE_TEXT,
    size: NOTE_TEXT.length,
    hash: "691c0624b05fc482ae46e3a2469808d6a5c09d71ac2d01c353e25fc25194f078",
  },
  image: {
    name: "chooser-image.png",
    base64:
      "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAKklEQVR4nO3NQQ0AAAjEsCPBv2UwAb9OwFrJ5LN+vQMAAAAAAAAAAIDDFhnEAX2X/8JuAAAAAElFTkSuQmCC",
    size: 120,
    hash: "c8c1b59060f01e41800153c097a7d3984f4b031214cbc7ccdf8e9d3bd56cf637",
  },
} as const;

// Lets late progress events arrive before a settled record is final.
const QUIET_WINDOW_MS = 750;

const RELEASE_TIMEOUT_MS = 3000;

export type ChooserKind = "text" | "image";

export type ChooserCheck = { field: string; actual: string; expected: string };

export type ChooserRecord = {
  entry: number;
  kind: ChooserKind;
  result: string;
  activity: string;
  settlements: number;
  lateProgressEvents: number;
  progressEvents: number;
  presentationHeldAfter: boolean;
  sourceIntact: boolean;
  final: boolean;
};

function fixtureDirectory(): Directory {
  return FileSystem.directory(`${FileSystem.cacheDirectory}chooser-actions/`);
}

function fixtureFile(kind: ChooserKind): File {
  return FileSystem.file(`${fixtureDirectory().uri}${CHOOSER_FIXTURES[kind].name}`);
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

// Polled: on Android the gate is released only once the host regains window focus.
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

async function sourceIntact(kind: ChooserKind): Promise<boolean> {
  try {
    const file = fixtureFile(kind);

    return file.exists && (await file.hash("sha256")) === CHOOSER_FIXTURES[kind].hash;
  } catch {
    return false;
  }
}

function expectedResult(kind: ChooserKind): string {
  return kind === "text" ? "dismissed" : "handed-off";
}

export function checksOf(record: ChooserRecord): Array<ChooserCheck> {
  return [
    { field: "result", actual: record.result, expected: expectedResult(record.kind) },
    { field: "settlements", actual: String(record.settlements), expected: "1" },
    { field: "late progress events", actual: String(record.lateProgressEvents), expected: "0" },
    {
      field: "presentation held after",
      actual: String(record.presentationHeldAfter),
      expected: "false",
    },
    { field: "source intact", actual: String(record.sourceIntact), expected: "true" },
  ];
}

export function summaryOf(record: ChooserRecord): string {
  if (!record.final) {
    return "pending";
  }

  const failed = checksOf(record).filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

const emptyRecord = (entry: number, kind: ChooserKind): ChooserRecord => ({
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

export class SharingChooserActionChecks {
  private records: Array<ChooserRecord> = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getRecords(): Array<ChooserRecord> {
    return this.records;
  }

  hasPending(): boolean {
    return this.records.some((record) => !record.final);
  }

  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "chooser latest: none"
      : `chooser latest: ${String(record.entry)} ${record.kind} ${record.result} ${summaryOf(record)}`;
  }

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

  private find(entry: number): ChooserRecord | undefined {
    return this.records.find((record) => record.entry === entry);
  }

  private patch(entry: number, patch: Partial<ChooserRecord>) {
    this.records = this.records.map((record) =>
      record.entry === entry ? { ...record, ...patch } : record,
    );
    this.emit();
  }

  async prepare(): Promise<string> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const note = fixtureFile("text");
    await note.writeText(CHOOSER_FIXTURES.text.text);
    const image = fixtureFile("image");
    await image.writeBase64(CHOOSER_FIXTURES.image.base64);

    const ok =
      note.size === CHOOSER_FIXTURES.text.size &&
      image.size === CHOOSER_FIXTURES.image.size &&
      (await sourceIntact("text")) &&
      (await sourceIntact("image"));

    return `chooser fixtures ready: ${String(ok)}`;
  }

  async cleanup(): Promise<void> {
    await fixtureDirectory().remove({ idempotent: true });
  }

  start(kind: ChooserKind): void {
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

    const settle = async (patch: Partial<ChooserRecord>) => {
      settled = true;
      const settlements = (this.find(entry)?.settlements ?? 0) + 1;
      this.patch(entry, { ...patch, settlements });
      await wait(QUIET_WINDOW_MS);
      this.patch(entry, {
        presentationHeldAfter: await presentationReleased(),
        sourceIntact: await sourceIntact(kind),
        final: true,
      });
    };

    const request: Promise<ShareResult> = Sharing.share(
      fixtureFile(kind),
      kind === "text"
        ? { onProgress, text: CHOOSER_TEXT, subject: CHOOSER_SUBJECT }
        : { onProgress },
    );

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

export const chooserActionChecks = new SharingChooserActionChecks();
