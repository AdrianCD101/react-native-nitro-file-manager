import { Platform } from "react-native";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { array, literal, object, parse, picklist, string } from "valibot";
import type { InferOutput } from "valibot";

import { PickerTestHooks } from "../../../../test-hooks/testing";

const TEXT = "C6 process-death fixture\n";

const SIZE = 25;

const HASH = "26fdaebc5e80ae5dd3569ad4df5ff3686205a6142dce6b4878a3e98603a7bc03";

const NAME = "c6-report.txt";

const RUNTIME = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const HOLD_TIMEOUT_MS = 180_000;

const ledgerSchema = object({
  version: literal(1),
  runtime: string(),
  nativeProcessId: string(),
  phase: picklist(["holder", "held", "inspected", "recovered"]),
  publishedBase: array(string()),
  holderUri: string(),
  stagedRequest: string(),
  recoveryUri: string(),
});

type Ledger = InferOutput<typeof ledgerSchema>;

export type ProcessDeathRecord = {
  step: string;
  rows: Array<[string, string]>;
  summary: string;
};

const sourceDirectory = () => FileSystem.createDirectory(`${FileSystem.documentDirectory}c6-qa/`);

const androidSourceDirectory = () =>
  FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-saf/c6-qa/`);

const sourceFile = () => FileSystem.createFile(`${sourceDirectory().uri}${NAME}`);

const fixtureFile = () =>
  Platform.OS === "android"
    ? FileSystem.createFile(`${androidSourceDirectory().uri}${NAME}`)
    : sourceFile();

const ledgerFile = () => FileSystem.createFile(`${FileSystem.documentDirectory}c6-qa-ledger.json`);

function pick(signal?: AbortSignal): Promise<File | undefined> {
  // N2 permits scripted selections on both platforms. Android's provider URI
  // resolves to the same backing file exposed by HarnessDocumentsProvider; the
  // import, beforeCommit hold and later staging sweep still run through
  // production code.
  if (Platform.OS === "ios") {
    PickerTestHooks.scriptNextSelection([sourceFile().uri], false);
  } else {
    PickerTestHooks.scriptNextSelection(
      [
        `content://com.nitrofilemanagerexample.documents/tree/root%2Fc6-qa/document/root%2Fc6-qa%2Fc6-report.txt`,
      ],
      false,
    );
  }

  return Picker.pickFile({
    mode: "copy",
    initialDirectory: Platform.OS === "ios" ? sourceDirectory() : undefined,
    signal,
  });
}

const same = (a: Array<string>, b: Array<string>) =>
  a.length === b.length && a.every((name, i) => name === b[i]);

async function names(uri: string): Promise<Array<string>> {
  const directory = FileSystem.createDirectory(uri);

  return directory.exists ? (await directory.list()).map((entry) => entry.basename).sort() : [];
}

async function fixtureMatches(file: File): Promise<boolean> {
  return (
    file.exists &&
    file.size === SIZE &&
    (await file.text()) === TEXT &&
    (await file.hash("sha256")) === HASH
  );
}

async function readLedger(): Promise<Ledger | undefined> {
  const file = ledgerFile();

  return file.exists ? parse(ledgerSchema, JSON.parse(await file.text())) : undefined;
}

function writeLedger(ledger: Ledger): Promise<void> {
  return ledgerFile().writeText(JSON.stringify(ledger));
}

function requestId(uri: string): string {
  const root = PickerTestHooks.importPublishedDirectory;

  if (!uri.startsWith(root)) {
    throw new Error("Owned copy is outside published imports.");
  }

  const id = uri.slice(root.length).split("/")[0];

  if (id === undefined || !/^[a-f0-9-]{36}$/.test(id)) {
    throw new Error("Invalid owned request id.");
  }

  return id;
}

function stagedDirectory(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) {
    throw new Error("Invalid staged request id.");
  }

  return FileSystem.createDirectory(`${PickerTestHooks.importStagingDirectory}${id}/`);
}

async function stagedFixtureMatches(id: string): Promise<boolean> {
  const children = await stagedDirectory(id).list();

  if (children.length !== 1 || !children[0]?.isDirectory) {
    return false;
  }

  const files = await FileSystem.createDirectory(children[0].uri).list();

  return (
    files.length === 1 &&
    files[0]?.basename === NAME &&
    (await fixtureMatches(FileSystem.createFile(files[0].uri)))
  );
}

/** C6 scripts the owned fixture on each platform and uses a real process kill. Inspect never resets or sweeps. */
export class PickerProcessDeathChecks {
  private records: Array<ProcessDeathRecord> = [];
  private listeners = new Set<() => void>();
  private phase = "unread";
  private heldController: AbortController | undefined;
  private heldResult: Promise<File | undefined> | undefined;

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getRecords(): Array<ProcessDeathRecord> {
    return this.records;
  }

  ledgerLine(): string {
    return `c6 ledger: ${this.phase}`;
  }

  holdLine(): string {
    return `c6 hold: ${PickerTestHooks.pickHoldStatus.state}`;
  }

  latestLine(): string {
    const record = this.records[0];

    return record === undefined ? "c6 latest: none" : `c6 latest: ${record.step} ${record.summary}`;
  }

  private verdict(step: string, checks: Array<[string, string | number | boolean, boolean]>) {
    const failed = checks.flatMap(([field, , ok]) => (ok ? [] : [field]));
    this.records = [
      {
        step,
        rows: checks.map(([field, value]) => [field, String(value)]),
        summary: failed.length === 0 ? "ok" : `fail: ${failed.join(", ")}`,
      },
      ...this.records,
    ];
    this.emit();
  }

  async prepare(): Promise<void> {
    const directory = Platform.OS === "android" ? androidSourceDirectory() : sourceDirectory();

    if (!directory.exists) {
      directory.create({ intermediates: true });
    }

    const file = FileSystem.createFile(`${directory.uri}${NAME}`);

    if (!file.exists) {
      await file.writeText(TEXT);
    }

    if (!(await fixtureMatches(file))) {
      throw new Error("C6 fixture bytes do not match.");
    }

    this.phase = (await readLedger())?.phase ?? "empty";
    this.emit();
  }

  async reset(): Promise<void> {
    await this.cleanup();
    PickerTestHooks.reset();
    await this.prepare();
    this.records = [];
    const staging = await names(PickerTestHooks.importStagingDirectory);
    const fixture = await fixtureMatches(fixtureFile());
    const gate = !(await PickerTestHooks.hasPresentation());
    this.verdict("baseline", [
      ["fixture exact", fixture, fixture],
      ["staging empty", staging.length, staging.length === 0],
      [
        "hold idle",
        PickerTestHooks.pickHoldStatus.state,
        PickerTestHooks.pickHoldStatus.state === "idle",
      ],
      [
        "requests zero",
        PickerTestHooks.nativeRequestsStarted,
        PickerTestHooks.nativeRequestsStarted === 0,
      ],
      ["gate free", gate, gate],
    ]);
  }

  async importHolder(): Promise<void> {
    if ((await readLedger()) !== undefined) {
      throw new Error("Start a new run first.");
    }

    const publishedBase = await names(PickerTestHooks.importPublishedDirectory);
    const file = await pick();

    if (file === undefined) {
      throw new Error("Import did not return c6-report.txt. Start a new run.");
    }

    await writeLedger({
      version: 1,
      runtime: RUNTIME,
      nativeProcessId: PickerTestHooks.nativeProcess.id,
      phase: "holder",
      publishedBase,
      holderUri: file.uri,
      stagedRequest: "",
      recoveryUri: "",
    });
    this.phase = "holder";
    const published = await names(PickerTestHooks.importPublishedDirectory);
    const expected = [...publishedBase, requestId(file.uri)].sort();
    const bytes = await fixtureMatches(file);
    const staging = await names(PickerTestHooks.importStagingDirectory);
    this.verdict("holder", [
      ["fixture bytes and hash", bytes, bytes],
      ["only holder published", same(published, expected), same(published, expected)],
      ["staging empty", staging.length, staging.length === 0],
      [
        "native process recorded",
        PickerTestHooks.nativeProcess.id,
        PickerTestHooks.nativeProcess.id.length > 0,
      ],
    ]);
  }

  async holdImport(): Promise<void> {
    const ledger = await this.requirePhase("holder");
    PickerTestHooks.holdNextPick("beforeCommit", HOLD_TIMEOUT_MS);
    this.heldController = new AbortController();
    let settled = false;
    this.heldResult = pick(this.heldController.signal).then(
      (file) => {
        settled = true;

        return file;
      },
      () => {
        settled = true;

        return undefined;
      },
    );

    try {
      const hold = await PickerTestHooks.awaitPickHold(HOLD_TIMEOUT_MS);
      const staging = await names(PickerTestHooks.importStagingDirectory);

      if (staging.length !== 1 || staging[0] === undefined) {
        throw new Error("Expected exactly one staged request.");
      }

      const stagedRequest = staging[0];

      await writeLedger({ ...ledger, phase: "held", stagedRequest });

      this.phase = "held";

      const holdRecord =
        Platform.OS === "android" ? await PickerTestHooks.readPickHoldRecord() : undefined;

      const published = await names(PickerTestHooks.importPublishedDirectory);
      const expected = [...ledger.publishedBase, requestId(ledger.holderUri)].sort();
      const stagedBytes = await stagedFixtureMatches(stagedRequest);
      this.verdict("held", [
        [
          "beforeCommit hold",
          `${hold.state} ${String(hold.stage)}`,
          hold.state === "held" && hold.stage === "beforeCommit",
        ],
        ["complete bytes in staging", stagedBytes, stagedBytes],
        ["nothing new published", same(published, expected), same(published, expected)],
        ["request unsettled", !settled, !settled],
        [
          "two native requests",
          PickerTestHooks.nativeRequestsStarted,
          PickerTestHooks.nativeRequestsStarted === 2,
        ],
        ...(Platform.OS === "android"
          ? [
              // SAFETY: the Android branch guarantees this is one verdict tuple.
              [
                "durable hold record",
                holdRecord === undefined
                  ? "missing"
                  : `${holdRecord.stage} ${holdRecord.requestId ?? ""} ${holdRecord.process.id}`,
                holdRecord?.stage === "beforeCommit" &&
                  holdRecord.requestId === stagedRequest &&
                  holdRecord.process.id === PickerTestHooks.nativeProcess.id,
              ] as [string, string | number | boolean, boolean],
            ]
          : []),
      ]);
    } catch (cause) {
      this.heldController.abort();
      PickerTestHooks.releasePickHold();
      await this.heldResult;
      throw cause;
    }
  }

  async inspectAfterKill(): Promise<void> {
    const ledger = await this.requirePhase("held");
    const staging = await names(PickerTestHooks.importStagingDirectory);
    const published = await names(PickerTestHooks.importPublishedDirectory);
    const expected = [...ledger.publishedBase, requestId(ledger.holderUri)].sort();
    const holder = await fixtureMatches(FileSystem.createFile(ledger.holderUri));
    const source = await fixtureMatches(fixtureFile());

    const currentProcess = PickerTestHooks.nativeProcess;

    const holdRecord =
      Platform.OS === "android" ? await PickerTestHooks.readPickHoldRecord() : undefined;

    const staged =
      same(staging, [ledger.stagedRequest]) && (await stagedFixtureMatches(ledger.stagedRequest));

    const gate = !(await PickerTestHooks.hasPresentation());
    await writeLedger({ ...ledger, phase: "inspected" });

    this.phase = "inspected";
    this.verdict("inspect", [
      ["runtime replaced", ledger.runtime !== RUNTIME, ledger.runtime !== RUNTIME],
      ...(Platform.OS === "android"
        ? [
            // SAFETY: the Android branch guarantees this is one verdict tuple.
            [
              "native process replaced",
              `${ledger.nativeProcessId} → ${currentProcess.id}`,
              ledger.nativeProcessId !== currentProcess.id &&
                holdRecord?.process.id === ledger.nativeProcessId,
            ] as [string, string | number | boolean, boolean],
          ]
        : []),
      [
        "native requests reset",
        PickerTestHooks.nativeRequestsStarted,
        PickerTestHooks.nativeRequestsStarted === 0,
      ],
      [
        "native presentations reset",
        PickerTestHooks.presentationsStarted,
        PickerTestHooks.presentationsStarted === 0,
      ],
      [
        "native sinks reset",
        PickerTestHooks.importSinksOpened,
        PickerTestHooks.importSinksOpened === 0,
      ],
      [
        "hold lost with process",
        PickerTestHooks.pickHoldStatus.state,
        PickerTestHooks.pickHoldStatus.state === "idle",
      ],
      ["abandoned staging survives", staged, staged],
      ["nothing published by dead request", same(published, expected), same(published, expected)],
      ["holder exact", holder, holder],
      ["source exact", source, source],
      ["gate free", gate, gate],
    ]);
  }

  async recoverByImport(): Promise<void> {
    const ledger = await this.requirePhase("inspected");

    let settlements = 0;

    const file = await pick().then(
      (value) => {
        settlements += 1;

        return value;
      },
      (cause: unknown) => {
        settlements += 1;

        throw cause;
      },
    );

    if (file === undefined) {
      throw new Error("Import did not return c6-report.txt. Start a new run.");
    }

    await writeLedger({ ...ledger, phase: "recovered", recoveryUri: file.uri });

    this.phase = "recovered";
    const staging = await names(PickerTestHooks.importStagingDirectory);
    const published = await names(PickerTestHooks.importPublishedDirectory);

    const expected = [
      ...ledger.publishedBase,
      requestId(ledger.holderUri),
      requestId(file.uri),
    ].sort();

    const bytes = await fixtureMatches(file);
    const holder = await fixtureMatches(FileSystem.createFile(ledger.holderUri));
    const source = await fixtureMatches(fixtureFile());
    const gate = !(await PickerTestHooks.hasPresentation());
    this.verdict("recovery", [
      ["settlements", settlements, settlements === 1],
      ["fixture bytes and hash", bytes, bytes],
      ["staging swept", staging.length, staging.length === 0],
      [
        "abandoned request never published",
        !published.includes(ledger.stagedRequest),
        !published.includes(ledger.stagedRequest),
      ],
      ["only complete copies published", same(published, expected), same(published, expected)],
      [
        "one new native request",
        PickerTestHooks.nativeRequestsStarted,
        PickerTestHooks.nativeRequestsStarted === 1,
      ],
      ["holder exact", holder, holder],
      ["source exact", source, source],
      ["gate free", gate, gate],
    ]);
  }

  private async requirePhase(phase: Ledger["phase"]): Promise<Ledger> {
    const ledger = await readLedger();

    if (ledger === undefined || ledger.phase !== phase) {
      throw new Error(`Expected C6 ledger phase ${phase}.`);
    }

    return ledger;
  }

  /** Only ledgered requests and this driver's source are removed; no global sweep/reset. */
  async cleanup(): Promise<void> {
    this.heldController?.abort();

    if (this.heldResult !== undefined) {
      PickerTestHooks.releasePickHold();
      await this.heldResult;
      this.heldResult = undefined;
      this.heldController = undefined;
    }

    const ledger = await readLedger();

    for (const uri of [ledger?.holderUri, ledger?.recoveryUri]) {
      if (uri) {
        await FileSystem.createDirectory(
          `${PickerTestHooks.importPublishedDirectory}${requestId(uri)}/`,
        ).remove({ idempotent: true });
      }
    }

    if (ledger?.stagedRequest) {
      await stagedDirectory(ledger.stagedRequest).remove({ idempotent: true });
    }

    await (Platform.OS === "android" ? androidSourceDirectory() : sourceDirectory()).remove({
      idempotent: true,
    });
    await ledgerFile().remove({ idempotent: true });
    this.phase = "empty";
    const ownedSource = Platform.OS === "android" ? androidSourceDirectory() : sourceDirectory();
    const staging = await names(PickerTestHooks.importStagingDirectory);
    const published = await names(PickerTestHooks.importPublishedDirectory);
    this.verdict("cleanup", [
      ["fixture removed", !ownedSource.exists, !ownedSource.exists],
      ["ledger removed", !ledgerFile().exists, !ledgerFile().exists],
      ["staging empty", staging.length, staging.length === 0],
      [
        "published baseline preserved",
        ledger === undefined || same(published, ledger.publishedBase),
        ledger === undefined || same(published, ledger.publishedBase),
      ],
    ]);
  }

  async cleanupUnlessWaiting(): Promise<void> {
    const ledger = await readLedger();

    if (
      this.heldResult !== undefined ||
      ledger?.phase === "held" ||
      ledger?.phase === "inspected"
    ) {
      return;
    }

    await this.cleanup();
  }
}

export const processDeathChecks = new PickerProcessDeathChecks();
