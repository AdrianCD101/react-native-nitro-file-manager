import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf, wait } from "../../driverSupport";

/**
 * AS-12 chooser-action driver (Android). Shares an owned text file with accompanying `text` and
 * `subject`, and an owned PNG, without awaiting the request, so the flow can act inside the system
 * chooser: back out of the text share, and use the chooser's own Edit action on the image. Those
 * actions exist only in the Android chooser. The driver owns what it can prove: exactly one
 * settlement, the expected result, no late progress events, the presentation gate released and the
 * source intact.
 *
 * Copy is not offered: the framework shows it only for a text-only preview, and the library always
 * attaches a file, so the preview is the file or the image (live check, Pixel_10 emulator,
 * September 29, 2026). The flow does not assert an absence that was never established as a
 * selector; the report records it.
 *
 * Expected values are constants, never library output. Records append oldest first.
 */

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

/** How long a settled record waits for late progress events before it is final. */
const QUIET_WINDOW_MS = 750;

/** How long a settled record waits for the presentation gate to be released. */
const RELEASE_TIMEOUT_MS = 3000;

export type ChooserKind = "text" | "image";

export type ChooserCheck = { field: string; actual: string; expected: string };

export type ChooserRecord = {
  entry: number;
  kind: ChooserKind;
  /** `presenting…` until settled, then `dismissed`, `handed-off` or `rejected: <code>`. */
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
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}chooser-actions/`);
}

function fixtureFile(kind: ChooserKind): File {
  return FileSystem.createFile(`${fixtureDirectory().uri}${CHOOSER_FIXTURES[kind].name}`);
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

/** Polled: on Android the gate is released only once the host regains window focus. */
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

/** The text share is backed out of (`dismissed`); the image share is handed to the chooser's Edit action. */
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

  /** `chooser latest: <n> <kind> <result> <summary>`, the newest record as one header line. */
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

  /** Idempotent: creates the folder if missing, rewrites both fixtures and verifies their hashes. */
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

  /** Fires one share without awaiting it; its record updates once it settles. */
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
