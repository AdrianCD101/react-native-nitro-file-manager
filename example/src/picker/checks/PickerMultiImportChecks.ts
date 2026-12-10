import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";

// AP-3. HarnessDocumentsProvider lists both `report.txt` fixtures in its root, so one
// multi-select picks both; rows render oldest first so entry 1 stays on screen after entry 2.

export const AP3_FIRST = {
  name: "report.txt",
  text: "First report fixture\n",
  size: 21,
  hash: "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867",
} as const;

export const AP3_SECOND = {
  name: "report.txt",
  text: "Second report fixture, different bytes\n",
  size: 39,
  hash: "b0fe279f9de3edbccaae8c3e60b3f6a45a80a04125aa4478015adad7d9e8e7b2",
} as const;

export type MultiRecord = {
  entry: 1 | 2;
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  count: number;
  basenamesOk: boolean;
  distinctUris: boolean;
  distinctParents: boolean;
  firstMatch: boolean;
  secondMatch: boolean;
  importsDelta: string;
  stagingEmpty: boolean;
  originalsIntact: boolean;
  // Entry 2 only (no overwrite); vacuously true for entry 1.
  priorCopiesIntact: boolean;
};

function harnessRoot(): Directory {
  if (Platform.OS !== "android") {
    throw new Error("AP-3 multi-import check is Android-only (Harness SAF root aliases).");
  }

  return FileSystem.directory(`${FileSystem.cacheDirectory}harness-saf/`);
}

async function countEntries(uri: string): Promise<number> {
  const directory = FileSystem.directory(uri);

  if (!directory.exists) {
    return 0;
  }

  return (await directory.list()).length;
}

async function hashOf(file: File): Promise<string | undefined> {
  try {
    return await file.hash("sha256");
  } catch {
    return undefined;
  }
}

// Same request-folder cleanup as `PickerImportChecks.removeImport`.
async function removeImport(file: File, published: string): Promise<void> {
  await file.remove({ idempotent: true });

  if (!file.uri.startsWith(published)) {
    return;
  }

  const relative = file.uri.slice(published.length);
  const requestFolder = relative.split("/")[0];

  if (requestFolder === undefined || requestFolder === "") {
    return;
  }

  await FileSystem.directory(`${published}${requestFolder}/`).remove({ idempotent: true });
}

// The screen serializes every action.
export class PickerMultiImportChecks {
  private records: Array<MultiRecord> = [];
  // Kept so entry 2 can re-check entry 1's bytes.
  private copiesByEntry = new Map<1 | 2, Array<File>>();

  getRecords(): Array<MultiRecord> {
    return this.records;
  }

  async prepare(): Promise<Array<string>> {
    const root = harnessRoot();

    if (!root.exists) {
      root.create({ intermediates: true });
    }

    const first = FileSystem.file(`${root.uri}first/${AP3_FIRST.name}`);
    const second = FileSystem.file(`${root.uri}second/${AP3_SECOND.name}`);
    const firstDir = FileSystem.directory(`${root.uri}first/`);
    const secondDir = FileSystem.directory(`${root.uri}second/`);

    if (!firstDir.exists) {
      firstDir.create({ intermediates: true });
    }

    if (!secondDir.exists) {
      secondDir.create({ intermediates: true });
    }

    await first.writeText(AP3_FIRST.text);
    await second.writeText(AP3_SECOND.text);
    const firstHash = await hashOf(first);
    const secondHash = await hashOf(second);

    const ready =
      first.exists &&
      first.size === AP3_FIRST.size &&
      firstHash === AP3_FIRST.hash &&
      second.exists &&
      second.size === AP3_SECOND.size &&
      secondHash === AP3_SECOND.hash;

    return [
      `ap3 fixture ready: ${String(ready)}`,
      `first sha256 match: ${String(firstHash === AP3_FIRST.hash)}`,
      `second sha256 match: ${String(secondHash === AP3_SECOND.hash)}`,
      "Select both report.txt entries in the Harness root listing (Show roots > Harness), long-press one then tap the other, then confirm.",
    ];
  }

  private async originalsIntact(): Promise<boolean> {
    const root = harnessRoot();
    const first = FileSystem.file(`${root.uri}first/${AP3_FIRST.name}`);
    const second = FileSystem.file(`${root.uri}second/${AP3_SECOND.name}`);

    return (
      first.exists &&
      (await hashOf(first)) === AP3_FIRST.hash &&
      second.exists &&
      (await hashOf(second)) === AP3_SECOND.hash
    );
  }

  private async priorEntryIntact(entry: 1 | 2): Promise<boolean> {
    const prior = this.copiesByEntry.get(entry);

    if (prior === undefined) {
      return true;
    }

    for (const file of prior) {
      const fresh = FileSystem.file(file.uri);

      if (!fresh.exists) {
        return false;
      }

      const hash = await hashOf(fresh);

      if (hash !== AP3_FIRST.hash && hash !== AP3_SECOND.hash) {
        return false;
      }
    }

    return true;
  }

  async run(
    entry: 1 | 2,
    pick: <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<MultiRecord> {
    const published = PickerTestHooks.importPublishedDirectory;
    const importsBefore = await countEntries(published);

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let files: Array<File> = [];

    try {
      files = await pick((signal) => Picker.pickFiles({ mode: "copy", signal }));
      settlements += 1;
      result =
        files.length === 0
          ? "dismissed"
          : files.length === 2
            ? "imported"
            : `partial: ${files.length}`;
    } catch (error) {
      settlements += 1;
      errorCode =
        error instanceof FileSystemError
          ? error.code
          : error instanceof Error
            ? error.message
            : String(error);
      result = `rejected: ${errorCode}`;
    }

    this.copiesByEntry.set(entry, files);
    const importsAfter = await countEntries(published);
    const stagingCount = await countEntries(PickerTestHooks.importStagingDirectory);

    const basenamesOk = files.length > 0 && files.every((file) => file.basename === AP3_FIRST.name);
    const distinctUris = files.length < 2 || new Set(files.map((f) => f.uri)).size === files.length;

    const distinctParents =
      files.length < 2 || new Set(files.map((f) => f.parentUri)).size === files.length;

    const hashes = await Promise.all(files.map((file) => hashOf(file)));
    const firstMatch = hashes.includes(AP3_FIRST.hash);
    const secondMatch = hashes.includes(AP3_SECOND.hash);

    const record: MultiRecord = {
      entry,
      result,
      settlements,
      errorCode,
      count: files.length,
      basenamesOk,
      distinctUris,
      distinctParents,
      firstMatch,
      secondMatch,
      importsDelta: String(importsAfter - importsBefore),
      stagingEmpty: stagingCount === 0,
      originalsIntact: await this.originalsIntact(),
      priorCopiesIntact: entry === 1 ? true : await this.priorEntryIntact(1),
    };

    this.records = [...this.records.filter((r) => r.entry !== entry), record].sort(
      (a, b) => a.entry - b.entry,
    );

    return record;
  }

  async verify(): Promise<Array<string>> {
    const all = [...(this.copiesByEntry.get(1) ?? []), ...(this.copiesByEntry.get(2) ?? [])];
    const uris = new Set(all.map((f) => f.uri));
    const parents = new Set(all.map((f) => f.parentUri));
    const hashes = await Promise.all(all.map((file) => hashOf(file)));
    const matchedFirst = hashes.filter((h) => h === AP3_FIRST.hash).length;
    const matchedSecond = hashes.filter((h) => h === AP3_SECOND.hash).length;

    const ok =
      all.length === 4 &&
      uris.size === 4 &&
      parents.size === 4 &&
      matchedFirst === 2 &&
      matchedSecond === 2 &&
      (await this.originalsIntact());

    return [`ap3 verify: ${String(ok)}`, `ap3 verify copies: ${String(all.length)}`];
  }

  async cleanup(): Promise<Array<string>> {
    const published = PickerTestHooks.importPublishedDirectory;

    for (const files of this.copiesByEntry.values()) {
      for (const file of files) {
        await removeImport(file, published);
      }
    }

    this.copiesByEntry.clear();
    this.records = [];
    const root = harnessRoot();
    await FileSystem.directory(`${root.uri}first/`).remove({ idempotent: true });
    await FileSystem.directory(`${root.uri}second/`).remove({ idempotent: true });

    return [`ap3 cleanup done: ${String(true)}`];
  }
}

export const multiImportChecks = new PickerMultiImportChecks();
