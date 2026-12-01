import { Platform } from "react-native";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { array, length, literal, object, parse, picklist, pipe, string } from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";
import type { PickStarter } from "../usePickerRunner";

const TEXT = "AP-13 grant fixture\n";

const SIZE = 20;

// Independently computed: printf 'AP-13 grant fixture\n' | shasum -a 256
const HASH = "efcd246b064e7c55aaa782c8532b420fd776eb687b1a33f64035e3d651d66a9b";

const NAME = "ap13-report.txt";

const RUNTIME = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const ANDROID = Platform.OS === "android";

const TOKEN = ANDROID
  ? /^nfm-picker:2:android:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  : /^nfm-picker:2:ios:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function requireCheck(value: boolean, message: string): asserts value {
  if (!value) {
    throw new Error(`AP-13: ${message}`);
  }
}

function sourceDirectory() {
  const root = ANDROID ? `${FileSystem.cacheDirectory}harness-saf/` : FileSystem.documentDirectory;

  return FileSystem.createDirectory(`${root}ap13-qa/`);
}

function ledgerFile() {
  return FileSystem.createFile(`${FileSystem.documentDirectory}ap13-qa-ledger.json`);
}

const ledgerSchema = object({
  version: literal(1),
  runtime: string(),
  phase: picklist(["persisted", "verified"]),
  pickedUri: string(),
  tokens: pipe(array(string()), length(2)),
});

type Ledger = InferOutput<typeof ledgerSchema>;

async function readLedger(): Promise<Ledger | undefined> {
  const file = ledgerFile();

  if (!file.exists) {
    return undefined;
  }

  requireCheck((file.size ?? Infinity) <= 4096, "Ledger exceeds its size limit.");

  return parse(ledgerSchema, JSON.parse(await file.text()));
}

async function writeLedger(ledger: Ledger) {
  await ledgerFile().writeText(JSON.stringify(ledger));
}

async function verifyOriginal() {
  const file = FileSystem.createFile(`${sourceDirectory().uri}${NAME}`);
  requireCheck(file.size === SIZE && (await file.text()) === TEXT, "Original bytes changed.");
  requireCheck((await file.hash("sha256")) === HASH, "Original hash changed.");
}

async function expectNotFound(token: string): Promise<boolean> {
  try {
    await Picker.restore(token);

    return false;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "notFound";
  }
}

/** Restores a token, requires a file, and returns its size/text/hash as one comparable string. */
async function readRestored(token: string): Promise<string> {
  const entry = await Picker.restore(token);
  requireCheck(!entry.isDirectory, "Restored entry is a directory.");
  const file = FileSystem.createFile(entry.uri);
  const text = await file.text();
  const hash = await file.hash("sha256");
  const size = file.size;

  return `${size}:${hash}:${text === TEXT}`;
}

const EXPECTED_READ = `${SIZE}:${HASH}:true`;

/**
 * AP-13 QA driver (kill leg): one real open-mode pick, persisted twice into two independent
 * registrations, tokens kept in a durable ledger, then restored after a real process death.
 * No scripted selections; the chooser is always the real one.
 */
export class PickerGrantKillDriver {
  details: Array<string> = [];

  async prepare(): Promise<string> {
    const source = sourceDirectory();

    if (!source.exists) {
      source.create({ intermediates: true });
    }

    const file = FileSystem.createFile(`${source.uri}${NAME}`);

    if (!file.exists) {
      await file.writeText(TEXT);
    }

    await verifyOriginal();
    const ledger = await readLedger();
    this.details = ledger === undefined ? [] : [`ledger tokens: ${ledger.tokens.length}`];

    return ledger === undefined ? "ap13 ready: fresh" : `ap13 ready: ${ledger.phase}`;
  }

  async reset(): Promise<string> {
    await this.cleanup();
    await this.prepare();
    requireCheck((await readLedger()) === undefined, "Ledger survived reset.");
    this.details = ["source ready, ledger empty"];

    return "ap13 baseline: ok";
  }

  async persist(pick: PickStarter): Promise<string> {
    requireCheck((await readLedger()) === undefined, "Start a new run before persisting.");
    const initialDirectory = ANDROID ? undefined : sourceDirectory();

    const picked = await pick((signal) =>
      Picker.pickFile({ mode: "open", initialDirectory, signal }),
    );

    requireCheck(picked !== undefined, `Chooser dismissed; select ${NAME}.`);
    requireCheck(picked.size === SIZE, "Picked file has the wrong size.");
    requireCheck((await picked.hash("sha256")) === HASH, "Picked file hash mismatch.");

    const first = await Picker.persist(picked);
    const second = await Picker.persist(picked);

    try {
      requireCheck(TOKEN.test(first) && TOKEN.test(second), "Token shape is wrong.");
      requireCheck(first !== second, "Two persists returned the same token.");
      requireCheck(
        !first.includes(picked.uri) && !second.includes(picked.uri),
        "Token is not opaque.",
      );

      if (ANDROID) {
        requireCheck(
          PickerTestHooks.hasPersistedGrant(picked.uri),
          "No system grant after persist.",
        );
      }

      await writeLedger({
        version: 1,
        runtime: RUNTIME,
        phase: "persisted",
        pickedUri: picked.uri,
        tokens: [first, second],
      });
    } catch (error) {
      await Picker.forget(first).catch(() => undefined);
      await Picker.forget(second).catch(() => undefined);
      throw error;
    }

    await verifyOriginal();
    this.details = [
      `picked scheme: ${picked.uri.split(":")[0]}`,
      `token A: ${first}`,
      `token B: ${second}`,
      `sha256: ${HASH}`,
      `runtime before kill: ${RUNTIME}`,
      `system grant held: ${ANDROID ? "true" : "n/a (iOS bookmark)"}`,
    ];

    return "ap13 persist: ok";
  }

  async verifyAfterKill(): Promise<string> {
    const ledger = await readLedger();
    requireCheck(
      ledger !== undefined && ledger.phase === "persisted",
      "Expected the persisted ledger; persist before the kill.",
    );
    requireCheck(ledger.runtime !== RUNTIME, "Kill and relaunch the app before verifying.");
    const [a, b] = ledger.tokens;

    const grantSurvived = ANDROID ? PickerTestHooks.hasPersistedGrant(ledger.pickedUri) : undefined;

    if (ANDROID) {
      requireCheck(grantSurvived === true, "System grant did not survive the kill.");
    }

    requireCheck((await readRestored(a)) === EXPECTED_READ, "Token A restored different bytes.");
    requireCheck((await readRestored(b)) === EXPECTED_READ, "Token B restored different bytes.");
    await verifyOriginal();

    await Picker.forget(a);
    requireCheck(await expectNotFound(a), "Forgotten token A still restores.");
    requireCheck(
      (await readRestored(b)) === EXPECTED_READ,
      "Token B lost access with A forgotten.",
    );

    if (ANDROID) {
      requireCheck(
        PickerTestHooks.hasPersistedGrant(ledger.pickedUri),
        "Forgetting A released the grant B still needs.",
      );
    }

    await Picker.forget(a);
    await Picker.forget(b);
    requireCheck(await expectNotFound(b), "Forgotten token B still restores.");
    await Picker.forget(b);

    const grantAfterAll = ANDROID
      ? String(PickerTestHooks.hasPersistedGrant(ledger.pickedUri))
      : "n/a";

    await writeLedger({ ...ledger, phase: "verified" });
    this.details = [
      `token A after kill: ${a}`,
      `token B after kill: ${b}`,
      `sha256: ${HASH}`,
      `previous runtime: ${ledger.runtime}`,
      `current runtime: ${RUNTIME}`,
      `system grant after kill: ${ANDROID ? "true" : "n/a (iOS bookmark)"}`,
      "restored A and B read the same bytes: true",
      "B still read after forgetting A: true",
      "repeated forget resolved: true",
      `system grant after both forgotten: ${grantAfterAll}`,
    ];

    return "ap13 after kill: ok";
  }

  async cleanup(): Promise<string> {
    const ledger = await readLedger().catch(() => undefined);

    for (const token of ledger?.tokens ?? []) {
      await Picker.forget(token).catch(() => undefined);
    }

    await sourceDirectory().remove({ idempotent: true });
    await ledgerFile().remove({ idempotent: true });
    requireCheck(!sourceDirectory().exists && !ledgerFile().exists, "Owned fixtures survived.");
    this.details = ["tokens forgotten, source and ledger removed"];

    return "ap13 cleanup: ok";
  }
}
