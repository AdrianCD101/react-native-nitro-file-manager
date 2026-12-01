import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareProgress } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { wait } from "../../driverSupport";
import { summarizeProgress } from "./progressSummary";
import type { ProgressEvent, ProgressExpectation, ProgressSummary } from "./progressSummary";

/**
 * AS-7 / SH9 progress driver, plus the AS-1 iOS "prepared bytes survive removal" leg.
 *
 * Every scenario calls the public `Sharing.share` with an `onProgress` callback and records
 * each event with its arrival time (ms since the call). The share sheet appears; the flow or
 * person dismisses it (Android Back, iOS outside tap) or picks a recipient. The button's own
 * await covers the whole request, so the screen meta returns to `fixture owned` only after the
 * request has settled and every row is final.
 *
 * Scenarios (AS-7):
 * - **known**: the three owned large files (about 4 MiB each, distinct ASCII content and
 *   distinct sizes). Every size is known, so `totalBytes` must equal the fixture sum.
 * - **zero**: the owned zero-byte file alone. `totalBytes` is known and `0`.
 * - **mixed**: large A, zero-byte, large B, in that order.
 * - **unknown** (Android only): the bundled `asset:///harness/hello.txt` plus the zero-byte
 *   file. Android never estimates an asset's size (see `SharingSource.kt`), so `totalBytes`
 *   must stay undefined in every event. iOS has no public source without a size estimate, so
 *   the unknown-total variant stays open there.
 *
 * - **unknown-pipe** (Android only, SH3): the zero-byte file plus a `pipe-` document from the
 *   Harness content provider. The provider reports no size and streams the bytes through a
 *   pipe, so `totalBytes` must stay undefined in every event although the zero-byte file's size
 *   is known, and the pipe's bytes must still be counted (`bytesCopied` reaches the pipe size).
 *
 * Scenario (AS-1): **saved-large** shares a 4 MiB sample with a known sha256 alone, deletes the
 * original once the sheet is up, and Verify saved copy reads it back (`kind: large`).
 *
 * Scenario (AS-1): **saved** seeds a 36-byte sample with a known sha256 and a zero-byte file
 * under `saved/`, shares both, and once the sheet covers the host (Android: `AppState` leaves
 * `active`; iOS: 1500 ms after the complete progress event, since an in-app sheet never changes
 * `AppState`) deletes both originals. After the person saves to Files, **Verify saved copy**
 * picks the saved file back in open mode and compares its sha256 with the pre-delete value.
 *
 * Owned fixtures live under `cache/share-progress/`. Prepare runs on mount, is idempotent and
 * rewrites every fixture; unmount removes the folder. Both go through one queue so a quick
 * remount never interleaves with the previous cleanup.
 *
 * All fixture content is ASCII. Rows are prefixed `<scenario>/<entry>` so every line is
 * globally unique; records render newest first.
 */

export type ProgressScenario =
  | "known"
  | "zero"
  | "mixed"
  | "unknown"
  | "unknown-pipe"
  | "saved"
  | "saved-large";

/** Deterministic ASCII content: a 64-byte line repeated to a 1024-byte block, `blocks` times. */
export function largeFixtureText(letter: string, blocks: number): string {
  const line = `${`AS-7 share progress fixture ${letter} `.padEnd(63, letter)}\n`;

  return line.repeat(16).repeat(blocks);
}

const LARGE_FIXTURES = [
  { name: "progress-a.txt", letter: "A", blocks: 4096 },
  { name: "progress-b.txt", letter: "B", blocks: 4097 },
  { name: "progress-c.txt", letter: "C", blocks: 4098 },
] as const;

type LargeName = (typeof LARGE_FIXTURES)[number]["name"];

const largeSize = (name: LargeName): number =>
  (LARGE_FIXTURES.find((fixture) => fixture.name === name)?.blocks ?? 0) * 1024;

const ZERO_NAME = "progress-zero.txt";

/** Bundled Android asset without a size estimate (`SharingSource.kt` never probes assets). */
export const UNKNOWN_ASSET = { uri: "asset:///harness/hello.txt", size: 26 } as const;

/**
 * Android provider pipe (SH3): `HarnessContentProvider` reports no size for `pipe-` names and
 * serves their bytes through a pipe. `printf 'AS-7 provider pipe unknown total\n' | shasum -a 256`.
 */
export const UNKNOWN_PIPE = {
  name: "pipe-as7-total.txt",
  uri: "content://com.nitrofilemanagerexample.harness/pipe-as7-total.txt",
  text: "AS-7 provider pipe unknown total\n",
  size: 33,
  hash: "6db8cd14f915788867ff25aba695f126294d3e6d47b322bdaa1fe14c6c277842",
} as const;

function harnessContentDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);
}

/** The AS-1 sample. sha256 computed independently with `shasum -a 256`. */
export const SAVED_SAMPLE = {
  name: "share-progress-report.txt",
  text: "First report: native prepared copy.\n",
  size: 36,
  hash: "4ca7118546bce956dda9a73ae872fa5291dc795f0961463a194c8895bd65cd3d",
} as const;

const SAVED_EMPTY_NAME = "share-progress-empty.txt";

/**
 * The AS-1 large sample: `largeFixtureText('L', 4096)`, 4 MiB. sha256 computed independently
 * with `python3 -c` over the same generator (`shasum -a 256` of the written file agrees).
 */
export const SAVED_LARGE = {
  name: "share-progress-large.txt",
  letter: "L",
  blocks: 4096,
  size: 4_194_304,
  hash: "871ba8d8891239260c33a30d5f7c4fec5ea94cb87bc425fa1726782a4d216a6d",
} as const;

/** sha256 of zero bytes, computed independently with `shasum -a 256 /dev/null`. */
const EMPTY_HASH = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** iOS has no host-lifecycle signal for an in-app sheet; wait this long after completion. */
const IOS_REMOVAL_DELAY_MS = 1500;

function rootDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}share-progress/`);
}

function savedDirectory(): Directory {
  return FileSystem.createDirectory(`${rootDirectory().uri}saved/`);
}

const rootFile = (name: string): File => FileSystem.createFile(`${rootDirectory().uri}${name}`);

const savedFile = (name: string): File => FileSystem.createFile(`${savedDirectory().uri}${name}`);

/** A rejection as a row value: the FileSystemError code, else the message. */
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

/**
 * Android: resolves once `AppState` leaves `active`, meaning the share sheet Activity covers
 * the host. JS timers pause while it is in front, so the fallback delay only applies if the
 * host is never covered.
 */
function untilHostCovered(): Promise<void> {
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

    void wait(IOS_REMOVAL_DELAY_MS).then(finish);
  });
}

export type PresentationRecheck = { entry: number; held: boolean };

export type RemovalOutcome = {
  removed: boolean;
  /** ms since the share call when both originals were gone. */
  at: number;
  trigger: string;
};

export type ProgressRecord = {
  scenario: ProgressScenario;
  entry: number;
  /** `handed-off`, `dismissed`, or `rejected: <code>`. */
  result: string;
  /** Times the request settled (resolve or reject). Must be exactly 1. */
  settlements: number;
  errorCode: string;
  activity: string;
  summary: ProgressSummary;
  /** ms since the call when the promise settled. */
  settledAt: number;
  /** ms since the call when `AppState` first left `active`; undefined if it never did. */
  hostCoveredAt: number | undefined;
  /** Complete event arrived no later than settlement. */
  finalBeforeSettle: boolean;
  /** `true` / `false`, or `unobserved` when the host was never covered (iOS in-app sheet). */
  finalBeforeHostCovered: string;
  presentationHeld: boolean;
  /** AS-1 only. */
  saved?: {
    preDeleteHashExpected: boolean;
    originalsRemoved: boolean;
    removedBeforeSettle: boolean;
    trigger: string;
  };
};

export type VerifyRecord = {
  entry: number;
  /** `picked`, `dismissed`, or `rejected: <code>`. */
  result: string;
  basename: string;
  size: string;
  /** Which owned saved copy was picked: `report`, `empty`, or `other`. */
  kind: string;
  /**
   * sha256 of the picked file equals the hash taken before the originals were deleted. The
   * report uses the hash recorded by the last saved run; the empty copy uses the zero-byte hash.
   */
  hashMatchesPreDelete: boolean;
  /** sha256 of the picked file equals the independently computed hash for its kind. */
  hashMatchesExpected: boolean;
  /** The shared originals are still gone, so the bytes came from the prepared copy. */
  originalsAbsent: boolean;
  /** `true`, `skipped` (not our sample), or `failed: <code>`. Observation only. */
  savedCopyRemoved: string;
};

/** Values the share's callbacks record while the request is pending. */
type ShareObservation = {
  hostCoveredAt?: number;
  removal?: Promise<RemovalOutcome>;
};

type Plan = {
  files: Array<File>;
  expected: ProgressExpectation;
  onComplete?: (start: number) => Promise<RemovalOutcome>;
};

let fixtureQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = fixtureQueue.then(work, work);
  fixtureQueue = next.catch(() => undefined);

  return next;
}

/** Example-only driver. The surrounding screen serializes every action. */
export class SharingProgressChecks {
  private entries = new Map<ProgressScenario, number>();
  private records: Array<ProgressRecord> = [];
  private verifies: Array<VerifyRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];
  /** sha256 of the AS-1 sample taken right before the last saved run deleted it. */
  private preDeleteHash: string | undefined;
  /** sha256 of the AS-1 large sample taken right before the last saved-large run deleted it. */
  private preDeleteLargeHash: string | undefined;

  getRecords(): Array<ProgressRecord> {
    return this.records;
  }

  getVerifies(): Array<VerifyRecord> {
    return this.verifies;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  async recheckPresentation(): Promise<PresentationRecheck> {
    const recheck = { entry: this.rechecks.length + 1, held: await presentationHeld() };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  /** Idempotent: rewrites every owned fixture and verifies sizes and the sample hash. */
  prepare(): Promise<Array<string>> {
    return enqueue(async () => {
      const root = rootDirectory();

      if (!root.exists) {
        root.create();
      }

      const sizes: Array<string> = [];
      let largeOk = true;

      for (const fixture of LARGE_FIXTURES) {
        const file = rootFile(fixture.name);
        await file.writeText(largeFixtureText(fixture.letter, fixture.blocks));
        largeOk = largeOk && file.exists && file.size === fixture.blocks * 1024;
        sizes.push(String(file.size));
      }

      const zero = rootFile(ZERO_NAME);
      await zero.writeText("");
      const zeroOk = zero.exists && zero.size === 0;
      const sampleOk = await this.seedSaved();
      const pipe = Platform.OS === "android" ? await this.seedPipe() : undefined;
      const pipeOk = pipe === undefined || pipe.ok;

      return [
        `share-progress fixtures ready: ${String(largeOk && zeroOk && sampleOk && pipeOk)}`,
        `large sizes: ${sizes.join(" ")}`,
        `zero size: ${String(zero.size)}`,
        `saved sample sha256 match: ${String(sampleOk)}`,
        ...(pipe === undefined ? [] : [`pipe source size: ${pipe.size}`]),
      ];
    });
  }

  /** Remove the owned folder, including any saved-run leftovers. */
  cleanup(): Promise<void> {
    return enqueue(async () => {
      await rootDirectory().remove({ idempotent: true });

      if (Platform.OS === "android") {
        await FileSystem.createFile(`${harnessContentDirectory().uri}${UNKNOWN_PIPE.name}`).remove({
          idempotent: true,
        });
      }
    });
  }

  /** Write the pipe document through file:// and read it back through content://. */
  private async seedPipe(): Promise<{ ok: boolean; size: string }> {
    const backing = harnessContentDirectory();

    if (!backing.exists) {
      backing.create({ intermediates: true });
    }

    await FileSystem.createFile(`${backing.uri}${UNKNOWN_PIPE.name}`).writeText(UNKNOWN_PIPE.text);
    const source = FileSystem.createFile(UNKNOWN_PIPE.uri);
    const hash = await source.hash("sha256");

    return {
      ok: source.exists && source.size === undefined && hash === UNKNOWN_PIPE.hash,
      size: String(source.size ?? "undefined"),
    };
  }

  private async seedSaved(): Promise<boolean> {
    const directory = savedDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const report = savedFile(SAVED_SAMPLE.name);
    await report.writeText(SAVED_SAMPLE.text);
    const empty = savedFile(SAVED_EMPTY_NAME);
    await empty.writeText("");
    const large = savedFile(SAVED_LARGE.name);
    await large.writeText(largeFixtureText(SAVED_LARGE.letter, SAVED_LARGE.blocks));
    const hash = await report.hash("sha256");
    const largeHash = await large.hash("sha256");

    return (
      report.size === SAVED_SAMPLE.size &&
      empty.size === 0 &&
      hash === SAVED_SAMPLE.hash &&
      large.size === SAVED_LARGE.size &&
      largeHash === SAVED_LARGE.hash
    );
  }

  private plan(scenario: ProgressScenario): Plan {
    const [a, b, c] = LARGE_FIXTURES;
    const zero = rootFile(ZERO_NAME);

    switch (scenario) {
      case "known": {
        const bytes = largeSize(a.name) + largeSize(b.name) + largeSize(c.name);

        return {
          files: [rootFile(a.name), rootFile(b.name), rootFile(c.name)],
          expected: { files: 3, bytes, totalBytes: bytes },
        };
      }

      case "zero":
        return { files: [zero], expected: { files: 1, bytes: 0, totalBytes: 0 } };
      case "mixed": {
        const bytes = largeSize(a.name) + largeSize(b.name);

        return {
          files: [rootFile(a.name), zero, rootFile(b.name)],
          expected: { files: 3, bytes, totalBytes: bytes },
        };
      }

      case "unknown":
        return {
          files: [FileSystem.createFile(UNKNOWN_ASSET.uri), zero],
          expected: { files: 2, bytes: UNKNOWN_ASSET.size, totalBytes: undefined },
        };
      case "unknown-pipe":
        return {
          files: [zero, FileSystem.createFile(UNKNOWN_PIPE.uri)],
          expected: { files: 2, bytes: UNKNOWN_PIPE.size, totalBytes: undefined },
        };
      case "saved": {
        const report = savedFile(SAVED_SAMPLE.name);
        const empty = savedFile(SAVED_EMPTY_NAME);

        return {
          files: [report, empty],
          expected: { files: 2, bytes: SAVED_SAMPLE.size, totalBytes: SAVED_SAMPLE.size },
          onComplete: async (start) => {
            const trigger =
              Platform.OS === "android"
                ? "host covered"
                : `${String(IOS_REMOVAL_DELAY_MS)} ms after complete`;

            await (Platform.OS === "android" ? untilHostCovered() : wait(IOS_REMOVAL_DELAY_MS));
            await report.remove({ idempotent: true });
            await empty.remove({ idempotent: true });

            return { removed: !report.exists && !empty.exists, at: Date.now() - start, trigger };
          },
        };
      }

      case "saved-large": {
        const large = savedFile(SAVED_LARGE.name);

        return {
          files: [large],
          expected: { files: 1, bytes: SAVED_LARGE.size, totalBytes: SAVED_LARGE.size },
          onComplete: async (start) => {
            const trigger =
              Platform.OS === "android"
                ? "host covered"
                : `${String(IOS_REMOVAL_DELAY_MS)} ms after complete`;

            await (Platform.OS === "android" ? untilHostCovered() : wait(IOS_REMOVAL_DELAY_MS));
            await large.remove({ idempotent: true });

            return { removed: !large.exists, at: Date.now() - start, trigger };
          },
        };
      }

      default: {
        const _exhaustiveCheck: never = scenario;

        return _exhaustiveCheck;
      }
    }
  }

  async run(scenario: ProgressScenario): Promise<ProgressRecord> {
    const entry = (this.entries.get(scenario) ?? 0) + 1;
    this.entries.set(scenario, entry);

    let preDeleteHashExpected = false;

    if (scenario === "saved") {
      await enqueue(() => this.seedSaved());
      this.preDeleteHash = await savedFile(SAVED_SAMPLE.name).hash("sha256");
      preDeleteHashExpected = this.preDeleteHash === SAVED_SAMPLE.hash;
    } else if (scenario === "saved-large") {
      await enqueue(() => this.seedSaved());
      this.preDeleteLargeHash = await savedFile(SAVED_LARGE.name).hash("sha256");
      preDeleteHashExpected = this.preDeleteLargeHash === SAVED_LARGE.hash;
    }

    const plan = this.plan(scenario);
    const events: Array<ProgressEvent> = [];
    // Written from callbacks, so kept on an object rather than narrowed `let`s.
    const observed: ShareObservation = {};
    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let activity = "none";

    const start = Date.now();

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && observed.hostCoveredAt === undefined) {
        observed.hostCoveredAt = Date.now() - start;
      }
    });

    const onProgress = (progress: ShareProgress) => {
      events.push({
        bytesCopied: progress.bytesCopied,
        totalBytes: progress.totalBytes,
        filesCopied: progress.filesCopied,
        totalFiles: progress.totalFiles,
        at: Date.now() - start,
      });

      if (
        plan.onComplete !== undefined &&
        observed.removal === undefined &&
        progress.filesCopied === progress.totalFiles
      ) {
        observed.removal = plan.onComplete(start);
      }
    };

    try {
      const outcome = await Sharing.share(plan.files, { onProgress });
      settlements += 1;
      result = outcome.outcome;
      activity = outcome.activity ?? "none";
    } catch (error) {
      settlements += 1;
      errorCode = error instanceof Error ? codeOf(error) : String(error);
      result = `rejected: ${errorCode}`;
    }

    const settledAt = Date.now() - start;
    subscription.remove();

    const summary = summarizeProgress(events, plan.expected);
    const completeAt = summary.completeAt;
    const removed = await observed.removal?.catch(() => undefined);
    const hostCoveredAt = observed.hostCoveredAt;

    const record: ProgressRecord = {
      scenario,
      entry,
      result,
      settlements,
      errorCode,
      activity,
      summary,
      settledAt,
      hostCoveredAt,
      finalBeforeSettle: completeAt !== undefined && completeAt <= settledAt,
      finalBeforeHostCovered:
        hostCoveredAt === undefined
          ? "unobserved"
          : String(completeAt !== undefined && completeAt <= hostCoveredAt),
      presentationHeld: await presentationHeld(),
      saved:
        scenario === "saved" || scenario === "saved-large"
          ? {
              preDeleteHashExpected,
              originalsRemoved: removed?.removed ?? false,
              removedBeforeSettle: removed !== undefined && removed.at <= settledAt,
              trigger: removed?.trigger ?? "not triggered",
            }
          : undefined,
    };

    this.records = [record, ...this.records];

    return record;
  }

  /**
   * AS-1: pick a saved copy back and compare it with the pre-delete hash. Recognises both owned
   * copies (the 36-byte report and the zero-byte file) so a run can verify and remove each one,
   * leaving Files clean for an immediate repeat.
   */
  async verifySavedCopy(): Promise<VerifyRecord> {
    const entry = this.verifies.length + 1;
    let result: string;
    let picked: File | undefined;

    try {
      picked = await Picker.pickFile({ mode: "open" });
      result = picked === undefined ? "dismissed" : "picked";
    } catch (error) {
      result = `rejected: ${error instanceof Error ? codeOf(error) : String(error)}`;
    }

    let hash: string | undefined;

    if (picked !== undefined) {
      try {
        hash = await picked.hash("sha256");
      } catch (error) {
        result = `hash failed: ${error instanceof Error ? codeOf(error) : String(error)}`;
      }
    }

    const kind =
      picked === undefined
        ? "other"
        : picked.basename.startsWith("share-progress-report")
          ? "report"
          : picked.basename.startsWith("share-progress-empty")
            ? "empty"
            : picked.basename.startsWith("share-progress-large")
              ? "large"
              : "other";

    const expectedHash =
      kind === "report"
        ? SAVED_SAMPLE.hash
        : kind === "empty"
          ? EMPTY_HASH
          : kind === "large"
            ? SAVED_LARGE.hash
            : undefined;

    const preDeleteHash =
      kind === "report"
        ? this.preDeleteHash
        : kind === "empty"
          ? EMPTY_HASH
          : kind === "large"
            ? this.preDeleteLargeHash
            : undefined;

    const hashMatchesExpected = hash !== undefined && hash === expectedHash;
    const size = picked === undefined ? "none" : String(picked.size ?? "undefined");
    let savedCopyRemoved = "skipped";

    // Remove only our own saved copies, so a repeat save does not collect "name 2" copies.
    if (picked !== undefined && hashMatchesExpected) {
      try {
        await picked.remove({ idempotent: true });
        savedCopyRemoved = "true";
      } catch (error) {
        savedCopyRemoved = `failed: ${error instanceof Error ? codeOf(error) : String(error)}`;
      }
    }

    const record: VerifyRecord = {
      entry,
      result,
      basename: picked?.basename ?? "none",
      size,
      kind,
      hashMatchesPreDelete: hash !== undefined && hash === preDeleteHash,
      hashMatchesExpected,
      originalsAbsent:
        kind === "large"
          ? !savedFile(SAVED_LARGE.name).exists
          : !savedFile(SAVED_SAMPLE.name).exists,
      savedCopyRemoved,
    };

    this.verifies = [record, ...this.verifies];

    return record;
  }
}

export const progressChecks = new SharingProgressChecks();
