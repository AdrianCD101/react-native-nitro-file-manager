import { AppState, Platform } from "react-native";
import { FileSystem, FileSystemError, Picker, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File, ShareProgress, ShareResult } from "react-native-nitro-file-manager";

// Relative import for the same reason as SharingOpenChecks: the package subpath does not
// resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";
import { largeFixtureText } from "./SharingProgressChecks";

/**
 * AS-5 / SH3 source-variant driver, Android and iOS reachable subsets.
 *
 * AS-5 shares picked open-mode originals, content sources and bundled assets, and requires
 * background native preparation, a responsive UI, provider MIME preservation (also for
 * extensionless files) and unchanged original hashes. On the Android emulator this driver
 * covers:
 *
 * - **Picked SAF originals** (open mode, through the real DocumentsUI, Harness › as5):
 *   `as5-report.txt` (`text/plain` from its extension) and the extensionless
 *   `mime-png-as5-notes`, for which the Harness provider declares `image/png` whatever the
 *   name or bytes. The second one is the provider-MIME-on-an-extensionless-name case.
 * - **Owned extensionless file** `cache/share-sources/as5-notes`: no provider and no extension,
 *   so no MIME is known and the contract's generic binary type applies.
 * - **Owned 16 MiB file** `cache/share-sources/as5-large.txt`, so preparation lasts long enough
 *   for the JS responsiveness probe to mean something.
 * - **Bundled asset** `asset:///harness/hello.txt` (26 bytes).
 * - **Provider pipe** `content://com.nitrofilemanagerexample.harness/pipe-as5-stream.txt` (26
 *   bytes; SH3 provider pipe). `HarnessContentProvider` reports no `OpenableColumns.SIZE` for
 *   `pipe-` names and serves their bytes through a pipe, like a mail or cloud provider, so the
 *   source has an unknown length and cannot be stat'ed or seeked. No chooser: the URI is built
 *   from the authority.
 *
 * One share sends all six in that order. Each item's evidence is read back after settlement
 * through the library's own share provider (`content://<app>.nitrofilemanager.sharing/...`), the
 * same URI and `getType` answer a recipient receives. The emulator has no storing recipient, so
 * this provider-side readback stands in for recipient-side readback. It reads the prepared copy
 * that the native retention policy keeps; the driver never removes prepared copies.
 *
 * Not reachable here, and left open or deferred on the card: genuine external and cloud providers (deferred
 * September 22, 2026) and recipient-app readback (no storing recipient on the emulator).
 *
 * **iOS subset.** iOS has no `asset://` scheme and no Harness provider, so the iOS branch shares
 * four sources: two originals picked in open mode through the Files picker from
 * `Documents/as5/` (On My iPhone › NitroFileManagerExample › as5; the picker opens there through
 * `initialDirectory`), `as5-report.txt` and the extensionless `as5-picked-notes`, then the same
 * owned extensionless and 16 MiB files. iOS hands the share sheet the prepared file URL, so the
 * recipient derives the UTType from the staged copy itself. The driver therefore reads each
 * prepared copy back directly from the library's staging directory
 * (`Library/Caches/nfm-sharing-v1/<batch>/<index>/<name>`, `SharingStore.root()`): staged name,
 * the staged file's MIME (from its UTType), whether that equals the original's, and sha256.
 *
 * Owned fixtures live under `cache/share-sources/` and the picked folder
 * (`cache/harness-saf/as5/` on Android, `Documents/as5/` on iOS). Prepare runs on mount, is
 * idempotent and rewrites every fixture; unmount removes both folders. All fixture content is
 * ASCII. Rows are prefixed `<kind>/<entry>` so every line is globally unique; records render
 * newest first.
 */

const IOS = Platform.OS === "ios";

export type PickSlot = "report" | "extensionless";

/** Sizes and sha256 values computed independently with `printf … | shasum -a 256`. */
export const SOURCE_FIXTURES = {
  report: {
    name: "as5-report.txt",
    text: "AS-5 picked report\n",
    size: 19,
    type: "text/plain",
    hash: "9e2c319eca33fbd76e8da50fbae44b563eb78a5c51402ec9a50a199de072a17d",
  },
  extensionless: {
    // `mime-png-` makes the Harness provider report `image/png` (HarnessDocumentsProvider.kt).
    name: "mime-png-as5-notes",
    text: "AS-5 provider-typed extensionless\n",
    size: 34,
    type: "image/png",
    hash: "4dc5cd0ea3ed3eb20dc1d4a6e7194c3833f8931513aa831a76d41acb98dd4274",
  },
  owned: {
    // Same bytes as the `notes` picker fixture in PickerCopyChecks.
    name: "as5-notes",
    text: "extensionless text\n",
    size: 19,
    type: "application/octet-stream",
    hash: "b2f48d9952ca316a61a4709a95bb13d85d45a68a92a62323bca13d4f0b481afc",
  },
  large: {
    // `largeFixtureText('S', 4096)` written four times; hash computed with python3 over the
    // same generator.
    name: "as5-large.txt",
    letter: "S",
    blocks: 4096,
    repeats: 4,
    size: 16_777_216,
    type: "text/plain",
    hash: "093d3f37f9928387b3814c41f23481073e354703480d9a8d90b4823b0958a98b",
  },
  asset: {
    uri: "asset:///harness/hello.txt",
    name: "hello.txt",
    size: 26,
    type: "text/plain",
    hash: "1ee1e615be2132c1244b975033b594bd087805b4a2fa9a45c279ddf0804a6718",
  },
  pipe: {
    // Android only. `pipe-` makes HarnessContentProvider report no size and stream the bytes
    // through a pipe (HarnessContentProvider.kt). `printf 'AS-5 provider pipe stream\n' | shasum -a 256`.
    name: "pipe-as5-stream.txt",
    uri: "content://com.nitrofilemanagerexample.harness/pipe-as5-stream.txt",
    text: "AS-5 provider pipe stream\n",
    size: 26,
    type: "text/plain",
    hash: "ffeaa9e8152dc35a24fabf75327a9a2022bd73419a9ff197ed6f25963ab580ae",
  },
} as const;

/**
 * iOS picked extensionless original, in `Documents/as5/`. Files has no provider that types it,
 * so no MIME is known (`File.type` is undefined; recipients see `public.data`).
 * `printf 'AS-5 picked extensionless\n' | shasum -a 256`.
 */
export const IOS_PICKED_EXTENSIONLESS = {
  name: "as5-picked-notes",
  text: "AS-5 picked extensionless\n",
  size: 26,
  type: "undefined",
  hash: "7e1e5d24ca11ca3b8f9b4c30b3c5da0592be317752911336b31eeb0c275ca2db",
} as const;

type Fixture = { name: string; text: string; size: number; type: string; hash: string };

/** The picked fixture for each slot on the current platform. */
const PICKED: Record<PickSlot, Fixture> = {
  report: SOURCE_FIXTURES.report,
  extensionless: IOS ? IOS_PICKED_EXTENSIONLESS : SOURCE_FIXTURES.extensionless,
};

/**
 * Share order: every item's expected staged name, MIME and sha256. The owned extensionless
 * file has no known MIME: Android's share provider answers the generic binary type, while on
 * iOS the staged copy has no MIME at all (UTType `public.data`).
 */
const SHARE_ITEMS: ReadonlyArray<{
  label: string;
  name: string;
  type: string;
  hash: string;
  /** The source reports no size (`File.size` is undefined), like a pipe-backed provider. */
  unknownSize?: true;
}> = IOS
  ? [
      { label: "picked report", ...PICKED.report },
      { label: "picked extensionless", ...PICKED.extensionless },
      { label: "owned extensionless", ...SOURCE_FIXTURES.owned, type: "undefined" },
      { label: "owned large", ...SOURCE_FIXTURES.large },
    ]
  : [
      { label: "picked report", ...SOURCE_FIXTURES.report },
      { label: "picked extensionless", ...SOURCE_FIXTURES.extensionless },
      { label: "owned extensionless", ...SOURCE_FIXTURES.owned },
      { label: "owned large", ...SOURCE_FIXTURES.large },
      { label: "bundled asset", ...SOURCE_FIXTURES.asset },
      { label: "provider pipe", ...SOURCE_FIXTURES.pipe, unknownSize: true },
    ];

/** Number of sources one share sends on this platform. */
export const SHARE_ITEM_COUNT = SHARE_ITEMS.length;

/** Library-internal share cache (`SharingStore.DIRECTORY`) and provider authority. */
const SHARE_CACHE = "nfm-sharing-v1/";

const SHARE_AUTHORITY = "com.nitrofilemanagerexample.nitrofilemanager.sharing";

const BATCH_ID = /^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;

/** Longest acceptable JS stall while native preparation runs. */
const RESPONSIVE_GAP_MS = 250;

/** The JS probe interval; each tick records the gap since the previous one. */
const TICK_MS = 16;

/** A call that returns its promise within this bound did not prepare on the JS thread. */
const PROMPT_RETURN_MS = 50;

export type PickRecord = {
  slot: PickSlot;
  entry: number;
  /** `picked`, `dismissed`, or `rejected: <code>`. */
  result: string;
  settlements: number;
  basename: string;
  /** The picked basename is the expected fixture name. */
  nameMatches: boolean;
  /** `content` for a SAF original, `file` for an iOS Files original. */
  scheme: string;
  /**
   * iOS only: the returned URL is the seeded original in `Documents/as5/` (open mode hands back
   * the document itself, not a copy). `undefined` on Android.
   */
  originalLocation: boolean | undefined;
  /** `File.type` as the provider reports it. */
  type: string;
  typeExpected: boolean;
  size: string;
  hashExpected: boolean;
};

export type ItemRecord = {
  index: number;
  label: string;
  /** Staged basename under `<batch>/<index>/`, or `missing`. */
  stagedName: string;
  nameExpected: boolean;
  /**
   * Android: `getType` of the staged copy through the library's share provider. iOS: `File.type`
   * of the staged copy itself (its UTType's MIME), which is what the recipient derives.
   */
  providerType: string;
  typeExpected: boolean;
  /** iOS only: the staged type equals the original's `File.type`. `undefined` on Android. */
  typeMatchesOriginal: boolean | undefined;
  stagedSize: string;
  /** sha256 of the staged copy, read through the share provider, equals the fixture hash. */
  stagedHashExpected: boolean;
  /** The source's sha256 after settlement equals the fixture hash. */
  originalHashUnchanged: boolean;
  /** `File.size` of the source after settlement, or `undefined` when the provider reports none. */
  sourceSize: string;
  /** A pipe-backed source reports no size; every other source reports one. */
  sourceSizeExpected: boolean;
  /** `ok` when every field above equals its expected value, else `fail: <field>, …`. */
  summary: string;
};

export type ShareRecord = {
  entry: number;
  /** `handed-off`, `dismissed`, `rejected: <code>`, or `skipped: <reason>`. */
  result: string;
  settlements: number;
  errorCode: string;
  activity: string;
  /** `Sharing.share` returned its promise within `PROMPT_RETURN_MS`. */
  returnedPromptly: boolean;
  /** Longest JS gap between the call and the complete progress event is within bound. */
  uiResponsive: boolean;
  /** The complete progress event arrived. */
  completeReported: boolean;
  /** `true` / `false`, or `unobserved` when the host was never covered. */
  completeBeforeHostCovered: string;
  /** Exactly one new batch directory appeared in the share cache. */
  batchFound: boolean;
  /** The new batch holds one item directory per requested attachment. */
  batchItems: string;
  presentationHeld: boolean;
  items: Array<ItemRecord>;
  /** Timing observations, never asserted by a flow. */
  callReturnMs: number;
  maxGapMs: number;
  ticks: number;
  completeAt: number | undefined;
  hostCoveredAt: number | undefined;
  settledAt: number;
};

export type PresentationRecheck = { entry: number; held: boolean };

/** The Harness provider's backing directory; the suites in __tests__ share it. */
function harnessContentDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);
}

function sourcesDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}share-sources/`);
}

/** The folder the picked originals live in: Harness › as5 on Android, Files' as5 on iOS. */
function safDirectory(): Directory {
  return FileSystem.createDirectory(
    IOS ? `${FileSystem.documentDirectory}as5/` : `${FileSystem.cacheDirectory}harness-saf/as5/`,
  );
}

/** A file URI as a comparable path: no scheme, decoded, without the `/private` alias. */
function pathOf(uri: string): string {
  return decodeURIComponent(uri.replace(/^file:\/\//, "")).replace(/^\/private\//, "/");
}

function shareCache(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}${SHARE_CACHE}`);
}

const ownedFile = (name: string): File => FileSystem.createFile(`${sourcesDirectory().uri}${name}`);

const safBacking = (name: string): File => FileSystem.createFile(`${safDirectory().uri}${name}`);

/** Milliseconds from the share start until completion and until the host was covered. */
type CoverageTimes = { completeAt?: number; hostCoveredAt?: number };

/** A rejection as a row value: the FileSystemError code, else the message. */
function codeOf(cause: unknown): string {
  if (cause instanceof FileSystemError) {
    return cause.code;
  }

  return messageOf(cause);
}

async function hashOf(file: File): Promise<string | undefined> {
  try {
    return await file.hash("sha256");
  } catch {
    return undefined;
  }
}

async function presentationHeld(): Promise<boolean> {
  try {
    return await PickerTestHooks.hasPresentation();
  } catch {
    return true;
  }
}

/** Batch directory names currently in the share cache. */
async function batchNames(): Promise<Set<string>> {
  const cache = shareCache();

  if (!cache.exists) {
    return new Set();
  }

  const entries = await cache.list();

  return new Set(
    entries
      .filter((entry) => entry.isDirectory && BATCH_ID.test(entry.basename))
      .map((entry) => entry.basename),
  );
}

let fixtureQueue: Promise<unknown> = Promise.resolve();

function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = fixtureQueue.then(work, work);
  fixtureQueue = next.catch(() => undefined);

  return next;
}

/** Example-only driver. The surrounding screen serializes every action. */
export class SharingSourceChecks {
  private picks = new Map<PickSlot, File>();
  private pickEntries = new Map<PickSlot, number>();
  private pickRecords: Array<PickRecord> = [];
  private shareRecords: Array<ShareRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];

  getPicks(): Array<PickRecord> {
    return this.pickRecords;
  }

  getShares(): Array<ShareRecord> {
    return this.shareRecords;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  async recheckPresentation(): Promise<PresentationRecheck> {
    const recheck = { entry: this.rechecks.length + 1, held: await presentationHeld() };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  /** Idempotent: rewrites every owned fixture and verifies each size and sha256. */
  prepare(): Promise<Array<string>> {
    return enqueue(async () => {
      const sources = sourcesDirectory();

      if (!sources.exists) {
        sources.create({ intermediates: true });
      }

      const saf = safDirectory();

      if (!saf.exists) {
        saf.create({ intermediates: true });
      }

      const { report, owned, large, asset, pipe } = SOURCE_FIXTURES;
      const extensionless = PICKED.extensionless;

      const check = async (file: File, size: number, hash: string) =>
        file.exists && file.size === size && (await hashOf(file)) === hash;

      const reportFile = safBacking(report.name);
      await reportFile.writeText(report.text);
      const extensionlessFile = safBacking(extensionless.name);
      await extensionlessFile.writeText(extensionless.text);
      const ownedNotes = ownedFile(owned.name);
      await ownedNotes.writeText(owned.text);

      const largeFile = ownedFile(large.name);
      const block = largeFixtureText(large.letter, large.blocks);
      await largeFile.writeText(block);

      for (let index = 1; index < large.repeats; index += 1) {
        await largeFile.writeText(block, { append: true });
      }

      const safOk =
        (await check(reportFile, report.size, report.hash)) &&
        (await check(extensionlessFile, extensionless.size, extensionless.hash));

      const ownedOk = await check(ownedNotes, owned.size, owned.hash);
      const largeOk = await check(largeFile, large.size, large.hash);

      if (IOS) {
        return [
          `share-source fixtures ready: ${String(safOk && ownedOk && largeOk)}`,
          `picked originals match: ${String(safOk)}`,
          `owned extensionless type: ${ownedNotes.type ?? "undefined"}`,
          `owned large size: ${String(largeFile.size)}`,
        ];
      }

      const assetFile = FileSystem.createFile(asset.uri);
      const assetOk = assetFile.exists && (await hashOf(assetFile)) === asset.hash;

      // The pipe document is written through file:// in the provider's backing folder and read
      // back through content://, where it reports no size and streams its bytes.
      const backing = harnessContentDirectory();

      if (!backing.exists) {
        backing.create({ intermediates: true });
      }

      await FileSystem.createFile(`${backing.uri}${pipe.name}`).writeText(pipe.text);
      const pipeSource = FileSystem.createFile(pipe.uri);

      const pipeOk =
        pipeSource.exists &&
        pipeSource.size === undefined &&
        (await hashOf(pipeSource)) === pipe.hash;

      return [
        `share-source fixtures ready: ${String(safOk && ownedOk && largeOk && assetOk && pipeOk)}`,
        `saf originals match: ${String(safOk)}`,
        `owned extensionless type: ${ownedNotes.type ?? "undefined"}`,
        `owned large size: ${String(largeFile.size)}`,
        `bundled asset match: ${String(assetOk)}`,
        `provider pipe match: ${String(pipeOk)}`,
        `provider pipe size: ${String(pipeSource.size ?? "undefined")}`,
      ];
    });
  }

  /** Remove both owned folders. Prepared share copies follow the native retention policy. */
  cleanup(): Promise<void> {
    return enqueue(async () => {
      this.picks.clear();
      await sourcesDirectory().remove({ idempotent: true });
      await safDirectory().remove({ idempotent: true });

      if (!IOS) {
        await FileSystem.createFile(
          `${harnessContentDirectory().uri}${SOURCE_FIXTURES.pipe.name}`,
        ).remove({ idempotent: true });
      }
    });
  }

  /**
   * Pick one original in open mode: Harness › as5 through the real DocumentsUI on Android, or
   * `Documents/as5/` through the Files picker on iOS, which opens there via `initialDirectory`.
   */
  async pick(slot: PickSlot): Promise<PickRecord> {
    const entry = (this.pickEntries.get(slot) ?? 0) + 1;
    this.pickEntries.set(slot, entry);

    const fixture = PICKED[slot];
    let settlements = 0;
    let result: string;
    let picked: File | undefined;

    try {
      picked = await Picker.pickFile(
        IOS ? { mode: "open", initialDirectory: safDirectory() } : { mode: "open" },
      );
      settlements += 1;
      result = picked === undefined ? "dismissed" : "picked";
    } catch (error) {
      settlements += 1;
      result = `rejected: ${codeOf(error)}`;
    }

    const nameMatches = picked?.basename === fixture.name;
    const type = picked?.type ?? "undefined";
    const hash = picked === undefined ? undefined : await hashOf(picked);

    // Only the expected original fills the slot, so a wrong pick cannot reach the share.
    if (picked !== undefined && nameMatches) {
      this.picks.set(slot, picked);
    } else {
      this.picks.delete(slot);
    }

    const record: PickRecord = {
      slot,
      entry,
      result,
      settlements,
      basename: picked?.basename ?? "none",
      nameMatches,
      scheme: picked === undefined ? "none" : (picked.uri.split(":")[0] ?? "none"),
      originalLocation: IOS
        ? picked !== undefined && pathOf(picked.uri) === pathOf(safBacking(fixture.name).uri)
        : undefined,
      type,
      typeExpected: type === fixture.type,
      size: picked === undefined ? "none" : String(picked.size ?? "undefined"),
      hashExpected: hash === fixture.hash,
    };

    this.pickRecords = [record, ...this.pickRecords];

    return record;
  }

  /** Share every source in `SHARE_ITEMS` order, then read each prepared copy back. */
  async share(): Promise<ShareRecord> {
    const entry = this.shareRecords.length + 1;
    const report = this.picks.get("report");
    const extensionless = this.picks.get("extensionless");

    if (report === undefined || extensionless === undefined) {
      const missing = [
        report === undefined ? "report" : undefined,
        extensionless === undefined ? "extensionless" : undefined,
      ]
        .filter((slot) => slot !== undefined)
        .join(", ");

      return this.store(skipped(entry, `pick ${missing} first`));
    }

    const sources: Array<File> = [
      report,
      extensionless,
      ownedFile(SOURCE_FIXTURES.owned.name),
      ownedFile(SOURCE_FIXTURES.large.name),
    ];

    if (!IOS) {
      sources.push(
        FileSystem.createFile(SOURCE_FIXTURES.asset.uri),
        FileSystem.createFile(SOURCE_FIXTURES.pipe.uri),
      );
    }

    const before = await batchNames();

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let activity = "none";
    // Written from callbacks, so kept on an object rather than narrowed `let`s.
    const observed: CoverageTimes = {};
    let ticks = 0;
    let maxGapMs = 0;

    const start = Date.now();
    let lastTick = start;

    let probing = true;

    const probe = setInterval(() => {
      const now = Date.now();
      maxGapMs = Math.max(maxGapMs, now - lastTick);
      lastTick = now;
      ticks += 1;
    }, TICK_MS);

    /** Ends the probe, counting the gap from the last tick to now. Runs once. */
    const stopProbe = () => {
      if (!probing) {
        return;
      }

      probing = false;
      clearInterval(probe);
      maxGapMs = Math.max(maxGapMs, Date.now() - lastTick);
    };

    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && observed.hostCoveredAt === undefined) {
        observed.hostCoveredAt = Date.now() - start;

        // Timers pause while the sheet covers the host; the probe measures preparation only.
        if (observed.completeAt === undefined) {
          stopProbe();
        }
      }
    });

    const onProgress = (progress: ShareProgress) => {
      if (observed.completeAt !== undefined || progress.filesCopied !== progress.totalFiles) {
        return;
      }

      observed.completeAt = Date.now() - start;

      if (observed.hostCoveredAt === undefined) {
        stopProbe();
      }
    };

    let pending: Promise<ShareResult>;

    try {
      pending = Sharing.share(sources, { onProgress });
    } catch (error) {
      pending = Promise.reject(error);
    }

    const callReturnMs = Date.now() - start;

    try {
      const outcome = await pending;
      settlements += 1;
      result = outcome.outcome;
      activity = outcome.activity ?? "none";
    } catch (error) {
      settlements += 1;
      errorCode = codeOf(error);
      result = `rejected: ${errorCode}`;
    }

    const settledAt = Date.now() - start;
    subscription.remove();
    stopProbe();

    const after = await batchNames();
    const created = [...after].filter((name) => !before.has(name));
    const batch = created.length === 1 ? created[0] : undefined;
    const items = await this.readBatch(batch, sources);
    const { completeAt, hostCoveredAt } = observed;

    return this.store({
      entry,
      result,
      settlements,
      errorCode,
      activity,
      returnedPromptly: callReturnMs <= PROMPT_RETURN_MS,
      uiResponsive: completeAt !== undefined && maxGapMs <= RESPONSIVE_GAP_MS,
      completeReported: completeAt !== undefined,
      completeBeforeHostCovered:
        hostCoveredAt === undefined
          ? "unobserved"
          : String(completeAt !== undefined && completeAt <= hostCoveredAt),
      batchFound: batch !== undefined,
      batchItems:
        batch === undefined ? `new batches ${String(created.length)}` : String(items.found),
      presentationHeld: await presentationHeld(),
      items: items.records,
      callReturnMs,
      maxGapMs,
      ticks,
      completeAt,
      hostCoveredAt,
      settledAt,
    });
  }

  private store(record: ShareRecord): ShareRecord {
    this.shareRecords = [record, ...this.shareRecords];

    return record;
  }

  /**
   * Read each prepared copy back, as a recipient would, and re-hash each source. Item
   * directories are `<batch>/<index>/<name>`. Android reads through the library's share
   * provider; iOS reads the staged file URL the share sheet was handed.
   */
  private async readBatch(
    batch: string | undefined,
    sources: Array<File>,
  ): Promise<{ found: number; records: Array<ItemRecord> }> {
    let found = 0;
    const records: Array<ItemRecord> = [];

    for (const [index, item] of SHARE_ITEMS.entries()) {
      let stagedName = "missing";
      let providerType = "unavailable";
      let stagedSize = "none";
      let stagedHash: string | undefined;

      if (batch !== undefined) {
        const directory = FileSystem.createDirectory(`${shareCache().uri}${batch}/${index}/`);

        if (directory.exists) {
          found += 1;
          const names = (await directory.list()).filter((e) => !e.isDirectory);
          stagedName =
            names.length === 1
              ? (names[0]?.basename ?? "missing")
              : `entries ${String(names.length)}`;

          if (names.length === 1) {
            const staged = FileSystem.createFile(
              IOS
                ? `${directory.uri}${encodeURIComponent(stagedName)}`
                : `content://${SHARE_AUTHORITY}/sharing/${batch}/${index}/${encodeURIComponent(stagedName)}`,
            );

            try {
              providerType = staged.type ?? "undefined";
              stagedSize = String(staged.size ?? "undefined");
            } catch (error) {
              providerType = `failed: ${codeOf(error)}`;
            }

            stagedHash = await hashOf(staged);
          }
        }
      }

      const source = sources[index];
      const originalHash = source === undefined ? undefined : await hashOf(source);
      const originalType = source === undefined ? "missing" : (source.type ?? "undefined");
      const sourceSize = source === undefined ? "missing" : String(source.size ?? "undefined");

      const fields = {
        nameExpected: stagedName === item.name,
        typeExpected: providerType === item.type,
        typeMatchesOriginal: IOS ? providerType === originalType : undefined,
        stagedHashExpected: stagedHash === item.hash,
        originalHashUnchanged: originalHash === item.hash,
        sourceSizeExpected: item.unknownSize === true ? sourceSize === "undefined" : true,
      };

      const failed = Object.entries(fields)
        .filter(([, value]) => value === false)
        .map(([field]) => field);

      records.push({
        index,
        label: item.label,
        stagedName,
        providerType,
        stagedSize,
        sourceSize,
        ...fields,
        summary: failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`,
      });
    }

    return { found, records };
  }
}

function skipped(entry: number, reason: string): ShareRecord {
  return {
    entry,
    result: `skipped: ${reason}`,
    settlements: 0,
    errorCode: "none",
    activity: "none",
    returnedPromptly: false,
    uiResponsive: false,
    completeReported: false,
    completeBeforeHostCovered: "unobserved",
    batchFound: false,
    batchItems: "none",
    presentationHeld: false,
    items: [],
    callReturnMs: 0,
    maxGapMs: 0,
    ticks: 0,
    completeAt: undefined,
    hostCoveredAt: undefined,
    settledAt: 0,
  };
}

export const sourceChecks = new SharingSourceChecks();
