import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareProgress } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

/**
 * AS-2 / SH2 duplicate names and repeated entries driver.
 *
 * Two owned sources share the basename `report.txt` with different contents:
 * `cache/duplicate/first/report.txt` and `cache/duplicate/second/report.txt`. **Share
 * duplicates** passes `[first, second, first]` to one `Sharing.share` call, so the batch has a
 * duplicate name and a repeated entry. The person (or flow) saves it to Files (On My iPhone),
 * which renames the clashes itself (for example `report 2.txt`).
 *
 * **Verify saved copies** picks the saved copies back in one multi-select open-mode pick and
 * checks the incoming payload, not Files' presentation: three items, contents
 * {first ×2, second ×1}, and every name derived from `report.txt`. Files' naming order and the
 * pick order are recorded as observations, never checks. Each copy whose bytes equal one of the
 * two fixtures is then removed, so a repeat run starts with no leftover `report*.txt`.
 *
 * Expected values come from the constants below (sha256 computed independently with
 * `python3 hashlib`), never from the library output. Records append oldest first, so rows
 * already on screen never move.
 */

export const DUPLICATE_FIRST = {
  text: "First report: native prepared copy.\n",
  size: 36,
  hash: "4ca7118546bce956dda9a73ae872fa5291dc795f0961463a194c8895bd65cd3d",
} as const;

export const DUPLICATE_SECOND = {
  text: "Second report: same name, different contents.\n",
  size: 46,
  hash: "d10020255648aac294b5f7f60f2bed232b08b319889220a12df08d875b9dbecb",
} as const;

export const DUPLICATE_NAME = "report.txt";

/** The requested batch, by fixture. */
const BATCH = ["first", "second", "first"] as const;

type FixtureKind = (typeof BATCH)[number];

const EXPECTED_FILES = BATCH.length;

const EXPECTED_BYTES = BATCH.reduce(
  (sum, kind) => sum + (kind === "first" ? DUPLICATE_FIRST.size : DUPLICATE_SECOND.size),
  0,
);

const expectedCount = (kind: FixtureKind) => BATCH.filter((entry) => entry === kind).length;

const SAVE_TO_FILES = "com.apple.DocumentManagerUICore.SaveToFiles";

export type DuplicateScenario = "share" | "verify";

export type DuplicateCheck = { field: string; actual: string; expected: string };

export type DuplicateRecord = {
  scenario: DuplicateScenario;
  entry: number;
  /** `handed off`, `dismissed`, `picked 3`, `rejected: <code>`, … */
  phase: string;
  checks: Array<DuplicateCheck>;
  /** Rows that describe what happened but never fail the record. */
  observations: Array<[string, string]>;
};

function rootDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}duplicate/`);
}

const sourceDirectory = (kind: FixtureKind): Directory =>
  FileSystem.createDirectory(`${rootDirectory().uri}${kind}/`);

const sourceFile = (kind: FixtureKind): File =>
  FileSystem.createFile(`${sourceDirectory(kind).uri}${DUPLICATE_NAME}`);

const fixtureOf = (kind: FixtureKind) => (kind === "first" ? DUPLICATE_FIRST : DUPLICATE_SECOND);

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

/** Which fixture a hash belongs to, or `other`. */
function kindOfHash(hash: string | undefined): FixtureKind | "other" {
  if (hash === DUPLICATE_FIRST.hash) {
    return "first";
  }

  if (hash === DUPLICATE_SECOND.hash) {
    return "second";
  }

  return "other";
}

/**
 * The number Files appended to a clashing name: `report.txt` is 1, `report 2.txt` is 2.
 * Unrecognised names sort last.
 */
function duplicateIndex(basename: string): number {
  if (basename === DUPLICATE_NAME) {
    return 1;
  }

  const match = /^report (\d+)\.txt$/.exec(basename);

  return match?.[1] === undefined ? Number.MAX_SAFE_INTEGER : Number(match[1]);
}

async function originalsIntact(): Promise<boolean> {
  for (const kind of ["first", "second"] as const) {
    const file = sourceFile(kind);

    if (!file.exists || (await file.hash("sha256")) !== fixtureOf(kind).hash) {
      return false;
    }
  }

  return true;
}

export function summaryOf(record: DuplicateRecord): string {
  const failed = record.checks.filter((check) => check.actual !== check.expected);

  return failed.length === 0 ? "ok" : `fail: ${failed.map((check) => check.field).join(", ")}`;
}

let fixtureQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = fixtureQueue.then(work, work);
  fixtureQueue = next.catch(() => undefined);

  return next;
}

/** Example-only driver. The surrounding screen serializes every action. */
export class SharingDuplicateChecks {
  private records: Array<DuplicateRecord> = [];

  getRecords(): Array<DuplicateRecord> {
    return this.records;
  }

  /** `duplicate latest: <scenario>/<n> <phase> <summary>`, the newest record as one header line. */
  latestLine(): string {
    const record = this.records.at(-1);

    return record === undefined
      ? "duplicate latest: none"
      : `duplicate latest: ${record.scenario}/${record.entry} ${record.phase} ${summaryOf(record)}`;
  }

  /** `pending` while an action runs or before the first record, `ok` when every record is ok. */
  summaryAll(running: boolean): string {
    if (running || this.records.length === 0) {
      return "pending";
    }

    return this.records.every((record) => summaryOf(record) === "ok") ? "ok" : "fail";
  }

  /** Idempotent: creates what is missing, rewrites both sources and verifies their hashes. */
  prepare(): Promise<string> {
    return enqueue(async () => {
      const root = rootDirectory();

      if (!root.exists) {
        root.create();
      }

      for (const kind of ["first", "second"] as const) {
        const directory = sourceDirectory(kind);

        if (!directory.exists) {
          directory.create();
        }

        await sourceFile(kind).writeText(fixtureOf(kind).text);
      }

      return `duplicate fixture ready: ${String(await originalsIntact())}`;
    });
  }

  /** Removes the owned `cache/duplicate/` folder. Saved Files copies are removed by verify. */
  cleanup(): Promise<void> {
    return enqueue(async () => {
      await rootDirectory().remove({ idempotent: true });
    });
  }

  private add(
    scenario: DuplicateScenario,
    phase: string,
    checks: Array<DuplicateCheck>,
    observations: Array<[string, string]>,
  ): DuplicateRecord {
    const entry = this.records.filter((record) => record.scenario === scenario).length + 1;
    const record = { scenario, entry, phase, checks, observations };
    this.records = [...this.records, record];

    return record;
  }

  /** AS-2 sender side: share first, second, first in one call and record the settlement. */
  async share(): Promise<DuplicateRecord> {
    const files = BATCH.map(sourceFile);
    const events: Array<ShareProgress> = [];
    let settlements = 0;
    let result: string;
    let activity = "none";
    let error = "none";

    try {
      const outcome = await Sharing.share(files, {
        onProgress: (progress) => {
          events.push(progress);
        },
      });

      settlements += 1;
      result = outcome.outcome;
      activity = outcome.activity ?? "none";
    } catch (cause) {
      settlements += 1;
      error = codeOf(cause);
      result = `rejected: ${error}`;
    }

    const last = events.at(-1);

    const complete = events.some(
      (event) => event.filesCopied === EXPECTED_FILES && event.bytesCopied === EXPECTED_BYTES,
    );

    const checks: Array<DuplicateCheck> = [
      { field: "result", actual: result, expected: "handed-off" },
      { field: "settlements", actual: String(settlements), expected: "1" },
      { field: "total files", actual: String(last?.totalFiles ?? "none"), expected: "3" },
      {
        field: "total bytes",
        actual: String(last?.totalBytes ?? "none"),
        expected: String(EXPECTED_BYTES),
      },
      { field: "complete reported", actual: String(complete), expected: "true" },
      { field: "presentation held", actual: String(await presentationHeld()), expected: "false" },
      { field: "originals intact", actual: String(await originalsIntact()), expected: "true" },
    ];

    // Android's storing-recipient leg is deferred; there the activity is an observation only.
    if (Platform.OS === "ios") {
      checks.push({ field: "activity", actual: activity, expected: SAVE_TO_FILES });
    }

    const phase = result === "handed-off" ? "handed off" : result;

    return this.add("share", phase, checks, [
      ["requested", BATCH.map((kind) => `${kind}/${DUPLICATE_NAME}`).join(", ")],
      ["activity seen", activity],
      ["error", error],
      ["progress events", String(events.length)],
    ]);
  }

  /**
   * AS-2 recipient side: pick the saved copies back together, check count, contents and names,
   * record Files' naming and the pick order, then remove every copy that is one of ours.
   */
  async verify(): Promise<DuplicateRecord> {
    let result: string;
    let picked: Array<File> = [];

    try {
      picked = await Picker.pickFiles({ mode: "open" });
      result = picked.length === 0 ? "dismissed" : "picked";
    } catch (error) {
      result = `rejected: ${codeOf(error)}`;
    }

    const items: Array<{ file: File; name: string; size: string; kind: FixtureKind | "other" }> =
      [];

    for (const file of picked) {
      let hash: string | undefined;

      try {
        hash = await file.hash("sha256");
      } catch {
        hash = undefined;
      }

      items.push({
        file,
        name: file.basename,
        size: String(file.size ?? "undefined"),
        kind: kindOfHash(hash),
      });
    }

    const count = (kind: FixtureKind | "other") =>
      String(items.filter((item) => item.kind === kind).length);

    const names = items.map((item) => item.name);
    const namesDerived = names.every((name) => name.startsWith("report") && name.endsWith(".txt"));
    const byFilesIndex = [...items].sort((a, b) => duplicateIndex(a.name) - duplicateIndex(b.name));

    let removed = 0;
    const removeFailures: Array<string> = [];

    // Remove only our own copies, so a repeat save lands on report.txt again.
    for (const item of items) {
      if (item.kind === "other") {
        continue;
      }

      try {
        await item.file.remove({ idempotent: true });
        removed += 1;
      } catch (error) {
        removeFailures.push(`${item.name}: ${codeOf(error)}`);
      }
    }

    const checks: Array<DuplicateCheck> = [
      { field: "result", actual: result, expected: "picked" },
      { field: "count", actual: String(items.length), expected: String(EXPECTED_FILES) },
      { field: "first copies", actual: count("first"), expected: String(expectedCount("first")) },
      {
        field: "second copies",
        actual: count("second"),
        expected: String(expectedCount("second")),
      },
      { field: "unknown copies", actual: count("other"), expected: "0" },
      { field: "names from report.txt", actual: String(namesDerived), expected: "true" },
      {
        field: "distinct names",
        actual: String(new Set(names).size === names.length),
        expected: "true",
      },
      { field: "copies removed", actual: String(removed), expected: String(EXPECTED_FILES) },
      { field: "originals intact", actual: String(await originalsIntact()), expected: "true" },
    ];

    const phase = result === "picked" ? `picked ${String(items.length)}` : result;

    return this.add("verify", phase, checks, [
      ["pick order", items.map((item) => `${item.name}=${item.kind} ${item.size} B`).join(", ")],
      ["files naming order", byFilesIndex.map((item) => item.kind).join(">") || "none"],
      ["requested order", BATCH.join(">")],
      ["remove failures", removeFailures.join("; ") || "none"],
    ]);
  }
}

export const duplicateChecks = new SharingDuplicateChecks();
