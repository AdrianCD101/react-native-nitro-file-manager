import { Platform } from "react-native";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File, PickFileOptions } from "react-native-nitro-file-manager";
import {
  array,
  length,
  literal,
  object,
  optional,
  parse,
  picklist,
  pipe,
  regex,
  string,
} from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import type { PickStarter } from "../usePickerRunner";
import { externalProvider as provider, hashOf } from "./externalProvider";

const ANDROID = Platform.OS === "android";

const COMMON = provider.common;

/**
 * External-provider QA driver (`qa-pickers-external-provider-android`; iOS by hand). One screen
 * covers the external legs of AP-2, AP-5, AP-7, AP-11, AP-13, AP-14, AP-15, iOS L3 acquisition
 * and AL-3. On Android the provider folder is the seeded `Download/nfm-ext-provider/` of the
 * system `ExternalStorageProvider` (see `externalProvider.ts`); the steps are the same:
 *
 * 1. The Preview folder is picked once through the real Files chooser (a directory pick,
 *    walked from this app's own start folder). Every later pick passes a Directory from that
 *    pick as `initialDirectory`, so Files opens in place with no further navigation.
 * 2. The driver creates one owned subfolder, `nfm-ext-qa/`, inside Preview's folder through that
 *    scoped access (AP-7's owned child) and removes it at cleanup. Preview's own files are only
 *    read. A failed run's subfolder is removed by the next run's folder pick.
 * 3. Tokens survive the flow's `launch:` kill in a Documents ledger.
 *
 * Every check is computed here from the constants below; each record renders one
 * `ext-<record>-summary` row (`ok` or `fail: <field>, …`) above its detail rows.
 */

const SUBFOLDER = "nfm-ext-qa";

const ORIGINAL = "nfm-ext-original.txt";

const SECOND = "nfm-ext-second.txt";

const ORIGINAL_TEXT = "AP-5 external original\n";

const SECOND_TEXT = "AP-5 external second\n";

const MULTI_MARKER = "multi open marker\n";

const SINGLE_MARKER = "single open marker\n";

const ROUNDTRIP = "nfm-ext-roundtrip.txt";

const ROUNDTRIP_TEXT = "AP-7 owned child round trip\n";

const AFTER_KILL = "nfm-ext-after-kill.txt";

const AFTER_FORGET = "nfm-ext-after-forget.txt";

const MID_READ = "nfm-ext-mid-read.txt";

const MID_READ_TEXT = "L2 external snapshot read\n";

const MID_READ_HASH = "cc53d42d53e71c887b0e5ec471a851b262a41feae36829a68518ff5662c07e25";

const TOKEN = provider.token;

const RUNTIME = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export type Check = {
  label: string;
  value: string;
  /** `undefined` marks a record-only row that the verdict does not judge. */
  ok?: boolean;
};

export type ExternalRecord = {
  name: string;
  checks: Array<Check>;
  summary: string;
};

const ledgerSchema = object({
  version: literal(1),
  runtime: string(),
  phase: picklist(["persisted", "verified"]),
  directoryToken: pipe(string(), regex(TOKEN)),
  fileTokens: pipe(array(pipe(string(), regex(TOKEN))), length(2)),
  folderUri: string(),
  snapshotToken: optional(pipe(string(), regex(TOKEN))),
});

type Ledger = InferOutput<typeof ledgerSchema>;

function ledgerFile(): File {
  return FileSystem.createFile(`${FileSystem.documentDirectory}ext-qa-ledger.json`);
}

async function readLedger(): Promise<Ledger | undefined> {
  const file = ledgerFile();

  if (!file.exists) {
    return undefined;
  }

  if ((file.size ?? Infinity) > 4096) {
    throw new Error("External ledger exceeds its size limit.");
  }

  return parse(ledgerSchema, JSON.parse(await file.text()));
}

/** This app's own folder, where the first (directory) pick starts before walking to Preview. */
function startDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.documentDirectory}ext-qa-start/`);
}

function summarize(checks: Array<Check>): string {
  const failed = checks.flatMap((row) => (row.ok === false ? [row.label] : []));

  return failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`;
}

/** Any value a check row can display; rendered with `String()`. */
type Displayable = string | number | boolean | bigint | symbol | null | undefined;

function check(label: string, value: Displayable, ok?: boolean): Check {
  return { label, value: String(value), ok };
}

function equals(label: string, actual: Displayable, expected: Displayable): Check {
  return { label, value: String(actual), ok: actual === expected };
}

async function expectNotFound(token: string): Promise<boolean> {
  return (await restoreOutcome(token)) === "notFound";
}

/** `restored`, or the rejection's error code. */
async function restoreOutcome(token: string): Promise<string> {
  try {
    await Picker.restore(token);

    return "restored";
  } catch (error) {
    return describeError(error);
  }
}

async function countEntries(uri: string): Promise<number> {
  const directory = FileSystem.createDirectory(uri);

  if (!directory.exists) {
    return 0;
  }

  return (await directory.list()).length;
}

async function removeImport(file: File): Promise<void> {
  const published = PickerTestHooks.importPublishedDirectory;
  await file.remove({ idempotent: true });

  if (!file.uri.startsWith(published)) {
    return;
  }

  const requestFolder = file.uri.slice(published.length).split("/")[0];

  if (requestFolder === undefined || requestFolder === "") {
    return;
  }

  await FileSystem.createDirectory(`${published}${requestFolder}/`).remove({ idempotent: true });
}

function describeError(cause: unknown): string {
  if (cause instanceof Error && "code" in cause) {
    return String(cause.code);
  }

  return cause instanceof Error ? cause.message : String(cause);
}

export class PickerExternalProviderDriver {
  records: Array<ExternalRecord> = [];

  /** Preview's folder from this runtime's pick or restore. */
  private folder: Directory | undefined;

  /** The Preview folder's token, persisted at the folder pick and ledgered at the open pick. */
  private pendingDirectoryToken: string | undefined;

  /** Objects `restoreAfterKill` returned in this runtime; the AP-15 holders. */
  private restoredFile: File | Directory | undefined;

  private restoredFolder: File | Directory | undefined;

  private ledger: Ledger | undefined;

  private subfolder(): Directory {
    if (this.folder === undefined) {
      throw new Error("Pick the Preview folder first.");
    }

    return provider.childDirectory(this.folder, SUBFOLDER);
  }

  private push(name: string, checks: Array<Check>): string {
    const summary = summarize(checks);
    this.records = [
      ...this.records.filter((record) => record.name !== name),
      { name, checks, summary },
    ];

    return `${name} ${summary}`;
  }

  private fail(name: string, cause: unknown): string {
    const message = cause instanceof Error ? cause.message : String(cause);

    return `${this.push(name, [check("error", `${describeError(cause)}: ${message}`, false)])} (${message})`;
  }

  /** Idempotent: seeds the start folder and reports the ledger phase. Runs on mount. */
  async prepare(): Promise<string> {
    const start = startDirectory();

    if (!start.exists) {
      start.create({ intermediates: true });
    }

    const marker = FileSystem.createFile(`${start.uri}ext-start.txt`);

    if (!marker.exists) {
      await marker.writeText("External provider start folder\n");
    }

    const ledger = await readLedger().catch(() => undefined);

    return ledger === undefined ? "ext ready: fresh" : `ext ready: ${ledger.phase}`;
  }

  /** Start a new run: forget any ledgered tokens and clear this runtime's records. */
  async reset(): Promise<string> {
    const ledger = await readLedger().catch(() => undefined);
    const tokens = ledger === undefined ? [] : [ledger.directoryToken, ...ledger.fileTokens];

    if (ledger?.snapshotToken !== undefined) {
      tokens.push(ledger.snapshotToken);
    }

    if (this.pendingDirectoryToken !== undefined) {
      tokens.push(this.pendingDirectoryToken);
    }

    this.pendingDirectoryToken = undefined;

    for (const token of tokens) {
      await Picker.forget(token).catch(() => undefined);
    }

    await ledgerFile().remove({ idempotent: true });
    this.records = [];
    this.folder = undefined;
    await this.prepare();

    return this.push("baseline", [
      check("stale tokens forgotten", tokens.length),
      equals("ledger exists", ledgerFile().exists, false),
      equals("start folder ready", startDirectory().exists, true),
    ]);
  }

  /**
   * AP-7 directory in place, AL-3 listing, iOS L3 acquisition. Walk Files from the start folder
   * to On My iPhone › Preview and tap Open.
   */
  async pickFolder(pick: PickStarter): Promise<string> {
    const name = "folder";

    try {
      const acquiredBefore = PickerTestHooks.grantsAcquired;

      const picked = await pick((signal) =>
        Picker.pickDirectory({ initialDirectory: startDirectory(), signal }),
      );

      if (picked === undefined) {
        throw new Error("Chooser dismissed; open the Preview folder.");
      }

      this.folder = picked;
      const acquired = PickerTestHooks.grantsAcquired - acquiredBefore;
      const preview = await provider.isProviderFolder(picked);
      const leftover = await provider.removeOwnedChild(picked, SUBFOLDER);

      // AP-7: an owned subfolder and children created through the picked directory's access.
      const sub = picked.createDirectory(SUBFOLDER);
      const original = sub.createFile(ORIGINAL);
      await original.writeText(ORIGINAL_TEXT);
      const second = sub.createFile(SECOND);
      await second.writeText(SECOND_TEXT);
      const roundtrip = sub.createFile(ROUNDTRIP);
      await roundtrip.writeText(ROUNDTRIP_TEXT);
      const roundtripRead = await provider.childFile(sub, ROUNDTRIP).text();
      await roundtrip.remove();
      const subNames = (await sub.list()).map((entry) => entry.basename).sort();

      // AL-3: listInfo on another app's folder under retained access.
      const rows = await picked.listInfo();
      const common = rows.find((row) => row.uri === provider.childUri(picked, COMMON.name, false));
      const subRow = rows.find((row) => row.uri === provider.childUri(picked, SUBFOLDER, true));
      const canonicalUris = rows.every((row) => provider.isCanonicalChildRow(picked, row));

      const nested = rows.some((row) => row.uri.endsWith(ORIGINAL));

      const commonBytes =
        common === undefined ? undefined : await hashOf(FileSystem.createFile(common.uri));

      const token = await Picker.persist(picked);
      this.pendingDirectoryToken = token;
      // Android: the directory registration holds a persisted tree grant (read from the system).

      const androidGrant = ANDROID
        ? [equals("persisted tree grant", PickerTestHooks.hasPersistedGrant(picked.uri), true)]
        : [];

      const acquiredAfterPersist = PickerTestHooks.grantsAcquired - acquiredBefore;

      return this.push(name, [
        equals("outside sandbox", provider.isExternal(picked.uri), true),
        equals("is directory", picked.isDirectory, true),
        equals("preview folder", preview, true),
        check("folder basename", picked.basename),
        check("folder uri", provider.canonical(picked.uri)),
        // iOS starts scoped access at the pick; Android takes its persistable grant at persist.
        ...(ANDROID
          ? [
              ...androidGrant,
              check(
                "grants acquired delta (pick, persist)",
                `${acquired}, ${acquiredAfterPersist}`,
              ),
            ]
          : [
              equals("scoped access acquired", acquired >= 1, true),
              check("grants acquired delta", acquired),
            ]),
        check("leftover subfolder removed", leftover),
        equals("roundtrip child read", roundtripRead, ROUNDTRIP_TEXT),
        equals("roundtrip child removed", provider.childFile(sub, ROUNDTRIP).exists, false),
        equals("owned children", subNames.join(","), [ORIGINAL, SECOND].join(",")),
        equals("listing canonical uris", canonicalUris, true),
        equals("listing common.png size", common?.size, COMMON.size),
        equals("listing common.png type", common?.type, COMMON.type),
        equals("listing common.png sha256", commonBytes, COMMON.sha256),
        equals(
          "listing owned subfolder row",
          subRow?.isDirectory === true && subRow.size === undefined,
          true,
        ),
        equals("listing immediate only", nested, false),
        check("listing rows", rows.length),
        check("storage kind", provider.storageKind),
        equals("directory token shape", TOKEN.test(token), true),
        equals("directory token opaque", !token.includes(picked.uri), true),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** AP-2 external: copy import of Preview's own common.png, mode omitted or explicit. */
  async pickCopy(pick: PickStarter, explicit: boolean): Promise<string> {
    const name = explicit ? "copy-explicit" : "copy-omitted";

    try {
      const folder = this.folder;

      if (folder === undefined) {
        throw new Error("Pick the Preview folder first.");
      }

      const published = PickerTestHooks.importPublishedDirectory;
      const before = await countEntries(published);

      const file = await pick((signal) => {
        const options: PickFileOptions = { initialDirectory: folder, signal };

        if (explicit) {
          options.mode = "copy";
        }

        return Picker.pickFile(options);
      });

      if (file === undefined) {
        throw new Error("Chooser dismissed; select common.png.");
      }

      const after = await countEntries(published);
      const staging = await countEntries(PickerTestHooks.importStagingDirectory);
      const hash = await hashOf(file);
      const original = provider.childFile(folder, COMMON.name);
      const originalHash = await hashOf(original);

      const checks = [
        equals("uri file scheme", file.uri.startsWith("file://"), true),
        equals("uri owned", file.uri.startsWith(published), true),
        equals("basename", file.basename, COMMON.name),
        equals("size", file.size, COMMON.size),
        equals("type", file.type, COMMON.type),
        equals("sha256 match", hash, COMMON.sha256),
        equals("imports delta", after - before, 1),
        equals("staging empty", staging, 0),
        equals(
          "original intact",
          original.size === COMMON.size && originalHash === COMMON.sha256,
          true,
        ),
      ];

      await removeImport(file);
      checks.push(
        equals("copy removed", !file.exists && (await countEntries(published)) === before, true),
      );

      return this.push(name, checks);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** AP-5 multi: open both owned originals in place, append a marker, read back independently. */
  async pickOpenMulti(pick: PickStarter): Promise<string> {
    const name = "open-multi";

    try {
      const sub = this.subfolder();
      const published = PickerTestHooks.importPublishedDirectory;
      const before = await countEntries(published);

      const files = await pick((signal) =>
        Picker.pickFiles({ initialDirectory: sub, mode: "open", signal }),
      );

      const names = files.map((file) => file.basename).sort();

      for (const file of files) {
        await file.writeText(MULTI_MARKER, { append: true });
      }

      const originalRead = await provider.childFile(sub, ORIGINAL).text();
      const secondRead = await provider.childFile(sub, SECOND).text();
      const after = await countEntries(published);
      const staging = await countEntries(PickerTestHooks.importStagingDirectory);

      return this.push(name, [
        equals("picked", names.join(","), [ORIGINAL, SECOND].join(",")),
        equals(
          "results are the originals",
          files.every((file) => provider.isInside(sub, file.uri)),
          true,
        ),
        equals(
          "outside sandbox",
          files.every((file) => provider.isExternal(file.uri)),
          true,
        ),
        equals("original readback", originalRead, ORIGINAL_TEXT + MULTI_MARKER),
        equals("second readback", secondRead, SECOND_TEXT + MULTI_MARKER),
        equals("imports delta", after - before, 0),
        equals("staging empty", staging, 0),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /**
   * AP-5 single open plus AP-7's "effects visible in the source folder" (Files lists the owned
   * original, which only exists through the directory pick). Persist the file twice (AP-11,
   * AP-13) and ledger all three tokens for the kill.
   */
  async pickOpenAndPersist(pick: PickStarter): Promise<string> {
    const name = "open";

    try {
      const sub = this.subfolder();
      const folder = this.folder;
      const directoryToken = this.pendingDirectoryToken;

      if (folder === undefined || directoryToken === undefined) {
        throw new Error("Pick the Preview folder first.");
      }

      const published = PickerTestHooks.importPublishedDirectory;
      const before = await countEntries(published);

      const file = await pick((signal) =>
        Picker.pickFile({ initialDirectory: sub, mode: "open", signal }),
      );

      if (file === undefined) {
        throw new Error(`Chooser dismissed; select ${ORIGINAL}.`);
      }

      const readBefore = await file.text();
      await file.writeText(SINGLE_MARKER, { append: true });
      const independent = await provider.childFile(sub, ORIGINAL).text();
      const after = await countEntries(published);
      const staging = await countEntries(PickerTestHooks.importStagingDirectory);
      const first = await Picker.persist(file);
      const second = await Picker.persist(file);

      const ledger: Ledger = {
        version: 1,
        runtime: RUNTIME,
        phase: "persisted",
        directoryToken,
        fileTokens: [first, second],
        folderUri: folder.uri,
      };

      await ledgerFile().writeText(JSON.stringify(ledger));
      const registrations = await PickerTestHooks.listRegistrations();

      return this.push(name, [
        ANDROID
          ? equals(
              "result is the original",
              provider.sameEntry(file.uri, provider.childUri(sub, ORIGINAL, false)),
              true,
            )
          : equals("result is the original", file.uri, `${sub.uri}${ORIGINAL}`),
        ...(ANDROID ? [check("result uri", file.uri)] : []),
        equals("outside sandbox", provider.isExternal(file.uri), true),
        equals("read before append", readBefore, ORIGINAL_TEXT + MULTI_MARKER),
        equals("independent readback", independent, ORIGINAL_TEXT + MULTI_MARKER + SINGLE_MARKER),
        equals("imports delta", after - before, 0),
        equals("staging empty", staging, 0),
        equals("file tokens shape", TOKEN.test(first) && TOKEN.test(second), true),
        equals("file tokens distinct", first !== second, true),
        equals("tokens opaque", !first.includes(file.uri) && !second.includes(file.uri), true),
        equals(
          "three registrations committed",
          [directoryToken, first, second].every((token) => registrations.includes(token)),
          true,
        ),
        check("token A", first),
        check("token B", second),
        check("runtime before kill", RUNTIME),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** AP-11, AP-13 after a real kill; iOS L3 re-acquisition from the saved bookmark. */
  async restoreAfterKill(): Promise<string> {
    const name = "after-kill";

    try {
      const ledger = await readLedger();

      if (ledger === undefined || ledger.phase !== "persisted") {
        throw new Error("Persist before the kill.");
      }

      const [a, b] = ledger.fileTokens;
      const acquiredBefore = PickerTestHooks.grantsAcquired;
      const folder = await Picker.restore(ledger.directoryToken);

      if (!folder.isDirectory) {
        throw new Error("The persisted folder token restored a file.");
      }

      const fileA = await Picker.restore(a);
      const fileB = await Picker.restore(b);
      const acquired = PickerTestHooks.grantsAcquired - acquiredBefore;
      const expected = ORIGINAL_TEXT + MULTI_MARKER + SINGLE_MARKER;
      const readA = fileA.isDirectory ? undefined : await FileSystem.createFile(fileA.uri).text();
      const readB = fileB.isDirectory ? undefined : await FileSystem.createFile(fileB.uri).text();
      const hashA = await hashOf(FileSystem.createFile(fileA.uri));
      const hashB = await hashOf(FileSystem.createFile(fileB.uri));

      this.folder = FileSystem.createDirectory(folder.uri);
      const restoredFolder = FileSystem.createDirectory(folder.uri);
      const listed = (await restoredFolder.list()).map((entry) => entry.basename);
      const grantBeforeForget = ANDROID ? PickerTestHooks.hasPersistedGrant(folder.uri) : undefined;
      const child = provider.childDirectory(folder, SUBFOLDER).createFile(AFTER_KILL);
      await child.writeText("after kill\n");
      const childRead = await child.text();
      await child.remove();

      await Picker.forget(a);
      const aGone = await expectNotFound(a);

      const bStill =
        (await FileSystem.createFile((await Picker.restore(b)).uri).text()) === expected;

      await Picker.forget(a);

      this.restoredFile = fileB;
      this.restoredFolder = folder;
      this.ledger = ledger;

      return this.push(name, [
        equals("new runtime", ledger.runtime !== RUNTIME, true),
        equals("directory kind", folder.isDirectory, true),
        ANDROID
          ? equals(
              "directory is the picked folder",
              provider.sameEntry(folder.uri, ledger.folderUri),
              true,
            )
          : equals("directory is the picked folder", folder.uri, ledger.folderUri),
        ...(ANDROID ? [equals("tree grant survived the kill", grantBeforeForget, true)] : []),
        equals("directory lists owned subfolder", listed.includes(SUBFOLDER), true),
        equals("directory child round trip", childRead, "after kill\n"),
        equals("file kinds", !fileA.isDirectory && !fileB.isDirectory, true),
        equals("token A reads marked original", readA, expected),
        equals("token B reads marked original", readB, expected),
        equals("A and B same sha256", hashA !== undefined && hashA === hashB, true),
        // Android's persisted grant survives the kill, so restore takes no new one.
        ...(ANDROID
          ? [check("grants acquired delta (not judged)", acquired)]
          : [
              equals("scoped access re-acquired", acquired >= 1, true),
              check("grants acquired delta", acquired),
            ]),
        equals("forgotten A notFound", aGone, true),
        equals("B usable after A forgotten", bStill, true),
        check("previous runtime", ledger.runtime),
        check("current runtime", RUNTIME),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /**
   * AP-15 external holders outlive forget; AP-14 external deletion reports notFound and keeps
   * its registration. Uses the objects `restoreAfterKill` returned in this runtime.
   *
   * On Android the AP-14 half is a separate action (`deleteSource`, button `ext-delete`), so a
   * failure there stays out of the AP-15 record; iOS keeps both halves in this one record.
   */
  async forgetWithHolders(): Promise<string> {
    const name = "holders";

    try {
      const ledger = this.ledger;
      const restoredFile = this.restoredFile;
      const restoredFolder = this.restoredFolder;

      if (ledger === undefined || restoredFile === undefined || restoredFolder === undefined) {
        throw new Error("Restore after the kill first.");
      }

      const releasedBefore = PickerTestHooks.grantsReleased;
      // The restored objects themselves are the holders (AP-15 "restored objects").
      // SAFETY: the restore step stores the picked directory in restoredFolder, so it is a Directory here.
      const folder = restoredFolder as Directory;
      // SAFETY: same restoredFolder invariant as above.
      const sub = provider.childDirectory(restoredFolder as Directory, SUBFOLDER);
      const listedDescendants = await sub.list();
      const listedOriginal = listedDescendants.find((entry) => entry.basename === ORIGINAL);
      // SAFETY: the restore step stores the picked file in restoredFile, so it is a File here.
      const holderFile = restoredFile as File;
      const handle = holderFile.open("read");

      // AP-15: forget the directory registration; every live holder keeps working.
      await Picker.forget(ledger.directoryToken);
      const directoryGone = await expectNotFound(ledger.directoryToken);
      const listAfter = (await folder.list()).some((entry) => entry.basename === SUBFOLDER);
      const created = sub.createFile(AFTER_FORGET);
      await created.writeText("after forget\n");
      const createdRead = await created.text();
      await created.remove();

      const listedRead =
        listedOriginal === undefined
          ? undefined
          : await FileSystem.createFile(listedOriginal.uri).text();

      const handleBytes = handle.readBytes(ORIGINAL_TEXT.length).byteLength;
      handle.close();
      const holderRead = await holderFile.text();
      const expected = ORIGINAL_TEXT + MULTI_MARKER + SINGLE_MARKER;
      const deletion = ANDROID ? [] : await this.deletionChecks(sub, ledger);

      return this.push(name, [
        equals("forgotten directory notFound", directoryGone, true),
        equals("folder holder lists after forget", listAfter, true),
        equals("subfolder holder creates after forget", createdRead, "after forget\n"),
        equals("listed descendant reads after forget", listedRead, expected),
        equals("read handle reads after forget", handleBytes, ORIGINAL_TEXT.length),
        equals("restored file holder reads after forget", holderRead, expected),
        ...deletion,
        check(
          "grants released delta (natural release, not judged)",
          PickerTestHooks.grantsReleased - releasedBefore,
        ),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** Android AP-14 half of `forgetWithHolders`, after it: delete the external source, then restore B. */
  async deleteSource(): Promise<string> {
    const name = "deletion";

    try {
      const ledger = this.ledger;
      const restoredFolder = this.restoredFolder;

      if (ledger === undefined || restoredFolder === undefined) {
        throw new Error("Forget with holders first.");
      }

      // SAFETY: restoredFolder holds the Directory stored by the restore step.
      return this.push(
        name,
        await this.deletionChecks(
          provider.childDirectory(restoredFolder as Directory, SUBFOLDER),
          ledger,
        ),
      );
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** L2: forget the owned external file's token while its scoped native read is parked. */
  async forgetDuringRead(): Promise<string> {
    const name = "mid-read";
    let token: string | undefined;
    let file: File | undefined;
    let read: Promise<{ text?: string; error?: string }> | undefined;
    const counter = { settlements: 0 };

    try {
      const ledger = await readLedger();

      if (ledger === undefined || ledger.phase !== "verified") {
        throw new Error("Complete Forget with holders first.");
      }

      const registrationsBefore = await PickerTestHooks.listRegistrations();

      const oldTokensGone = [ledger.directoryToken, ...ledger.fileTokens].every(
        (old) => !registrationsBefore.includes(old),
      );

      file = this.subfolder().createFile(MID_READ);
      await file.writeText(MID_READ_TEXT);
      token = await Picker.persist(file);
      // Durable ownership ledger is written before parking the serial filesystem queue.
      await ledgerFile().writeText(JSON.stringify({ ...ledger, snapshotToken: token }));
      const registered = await PickerTestHooks.listRegistrations();
      const releasedBefore = PickerTestHooks.grantsReleased;
      PickerTestHooks.holdNextSnapshotRead(file.uri, 30_000);
      read = file.text().then(
        (text) => {
          counter.settlements += 1;

          return { text };
        },
        (cause: unknown) => {
          counter.settlements += 1;

          return { error: describeError(cause) };
        },
      );

      const checks: Array<Check> = [
        equals("outside sandbox", provider.isExternal(file.uri), true),
        equals("old scenario tokens gone", oldTokensGone, true),
        equals("one new registration", registered.length - registrationsBefore.length, 1),
        equals("read token registered", registered.includes(token), true),
      ];

      try {
        const retainedScope = await PickerTestHooks.awaitSnapshotReadHold(5000);
        checks.push(
          equals("snapshot retains scoped access", retainedScope, true),
          equals("hold before forget", PickerTestHooks.snapshotReadHoldState, "held"),
          equals("settlements before forget", counter.settlements, 0),
        );
        await Picker.forget(token);
        const forgotten = await restoreOutcome(token);
        const registrationsAfter = await PickerTestHooks.listRegistrations();
        checks.push(
          equals("forget completed while held", PickerTestHooks.snapshotReadHoldState, "held"),
          equals("forgotten token restore", forgotten, "notFound"),
          equals("settlements after forget", counter.settlements, 0),
          equals(
            "registration baseline restored",
            registrationsAfter.join(","),
            registrationsBefore.join(","),
          ),
          equals(
            "scoped releases during held read",
            PickerTestHooks.grantsReleased - releasedBefore,
            0,
          ),
        );
      } finally {
        PickerTestHooks.releaseSnapshotReadHold();
      }

      const result = await read;
      checks.push(
        equals("hold after release", PickerTestHooks.snapshotReadHoldState, "released"),
        equals("read result", result.text, MID_READ_TEXT),
        equals("read error", result.error ?? "none", "none"),
        equals("read settlements", counter.settlements, 1),
        equals("source size", file.size, 26),
        equals("source sha256", await file.hash("sha256"), MID_READ_HASH),
      );
      await file.remove();
      checks.push(equals("owned read source removed", file.exists, false));
      await ledgerFile().writeText(JSON.stringify({ ...ledger, snapshotToken: undefined }));

      return this.push(name, checks);
    } catch (error) {
      return this.fail(name, error);
    } finally {
      PickerTestHooks.releaseSnapshotReadHold();

      if (read !== undefined) {
        await read;
      }

      if (token !== undefined) {
        await Picker.forget(token);
      }

      if (file !== undefined) {
        await file.remove({ idempotent: true });
      }
    }
  }

  /** AP-14: delete the external source through the live holder, then restore B; forget B. */
  private async deletionChecks(sub: Directory, ledger: Ledger): Promise<Array<Check>> {
    const b = ledger.fileTokens[1];
    await provider.childFile(sub, ORIGINAL).remove();
    const deletedOutcome = await restoreOutcome(b);
    const deletedNotFound = deletedOutcome === "notFound";
    const retained = (await PickerTestHooks.listRegistrations()).includes(b);
    const recreated = sub.createFile(ORIGINAL);
    await recreated.writeText(ORIGINAL_TEXT);
    let recreatedOutcome = "restored";

    try {
      await Picker.restore(b);
    } catch (error) {
      recreatedOutcome = describeError(error);
    }

    await Picker.forget(b);
    const bGone = await expectNotFound(b);
    await Picker.forget(b);
    await ledgerFile().writeText(JSON.stringify({ ...ledger, phase: "verified" }));

    return [
      equals("deleted source restore notFound", deletedNotFound, true),
      check("deleted source restore outcome", deletedOutcome),
      equals("registration retained after failed restore", retained, true),
      check("recreated source restore (identity not assumed)", recreatedOutcome),
      equals("forgotten B notFound", bGone, true),
      check("repeated forget resolved", true, true),
    ];
  }

  /** Remove the owned subfolder from Preview's folder and the ledger; forget leftover tokens. */
  async cleanup(): Promise<string> {
    const name = "cleanup";

    try {
      const ledger = await readLedger().catch(() => undefined);

      const tokens = ledger === undefined ? [] : [ledger.directoryToken, ...ledger.fileTokens];

      if (ledger?.snapshotToken !== undefined) {
        tokens.push(ledger.snapshotToken);
      }

      if (this.pendingDirectoryToken !== undefined) {
        tokens.push(this.pendingDirectoryToken);
      }

      this.pendingDirectoryToken = undefined;

      for (const token of tokens) {
        await Picker.forget(token).catch(() => undefined);
      }

      const folder = this.folder;
      let subfolderAbsent: boolean | undefined;

      if (folder !== undefined) {
        await provider.removeOwnedChild(folder, SUBFOLDER);
        subfolderAbsent = !provider.listsChildDirectory(await folder.listInfo(), folder, SUBFOLDER);
      }

      await ledgerFile().remove({ idempotent: true });

      const commonIntact =
        folder === undefined ? undefined : await provider.isProviderFolder(folder);

      return this.push(name, [
        equals("owned subfolder absent", subfolderAbsent, true),
        equals("preview common.png intact", commonIntact, true),
        equals("ledger exists", ledgerFile().exists, false),
      ]);
    } catch (error) {
      return this.fail(name, error);
    }
  }

  /** Unmount tidy-up (a person navigating back); a `launch:` kill never runs it. */
  async unmount(): Promise<void> {
    if (this.folder !== undefined) {
      await this.cleanup();
    }
  }
}
