import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";

// AP-2 import. The person selects the fixture in the real chooser (nothing scripts it); its
// SHA-256 was computed independently with node:crypto.

export type ImportVariant = "default" | "copy";

export type ImportRecord = {
  variant: ImportVariant;
  entry: number;
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  uriIsFile: boolean;
  uriOwned: boolean;
  basename: string;
  size: string;
  type: string;
  hashMatch: boolean;
  textMatch: boolean;
  importsDelta: string;
  stagingEmpty: boolean;
  // A copy, not a move.
  originalIntact: boolean;
  copyRemoved: boolean;
};

export const AP2_FIXTURE = {
  name: "report.txt",
  text: "First report fixture\n",
  size: 21,
  type: "text/plain",
  hash: "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867",
} as const;

function sourceDirectory(): Directory {
  const parent =
    Platform.OS === "android"
      ? `${FileSystem.cacheDirectory}harness-saf/`
      : FileSystem.documentDirectory;

  return FileSystem.directory(`${parent}ap2/`);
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

// Copies land in `<published>/<request-id>/<index>/<name>` (seen on Android), so removing only
// the file would leave two empty folders and the published count above its baseline.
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
export class PickerImportChecks {
  private entries = new Map<ImportVariant, number>();
  private records: Array<ImportRecord> = [];
  // Includes copies that failed verification.
  private owned = new Map<string, File>();

  getRecords(): Array<ImportRecord> {
    return this.records;
  }

  async prepare(): Promise<Array<string>> {
    const directory = sourceDirectory();
    const parent = FileSystem.directory(directory.parentUri ?? directory.uri);

    if (!parent.exists) {
      parent.create({ intermediates: true });
    }

    if (!directory.exists) {
      directory.create();
    }

    const file = FileSystem.file(`${directory.uri}${AP2_FIXTURE.name}`);
    await file.writeText(AP2_FIXTURE.text);
    const hash = await hashOf(file);
    const ready = file.exists && file.size === AP2_FIXTURE.size && hash === AP2_FIXTURE.hash;

    return [
      `ap2 fixture ready: ${String(ready)}`,
      file.uri,
      `source size: ${String(file.size)}`,
      `source sha256 match: ${String(hash === AP2_FIXTURE.hash)}`,
      Platform.OS === "android"
        ? "Select Harness › ap2 › report.txt in the chooser."
        : "Files opens in ap2; select report.txt.",
    ];
  }

  async run(
    variant: ImportVariant,
    pick: <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<ImportRecord> {
    const entry = (this.entries.get(variant) ?? 0) + 1;
    this.entries.set(variant, entry);

    const source = FileSystem.file(`${sourceDirectory().uri}${AP2_FIXTURE.name}`);
    const published = PickerTestHooks.importPublishedDirectory;
    const importsBefore = await countEntries(published);

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let file: File | undefined;

    // iOS: pin Files to the fixture folder. Android ignores a directory the user has not picked.
    const initialDirectory = Platform.OS === "ios" ? sourceDirectory() : undefined;

    try {
      file = await pick((signal) =>
        variant === "copy"
          ? Picker.pickFile({ mode: "copy", initialDirectory, signal })
          : Picker.pickFile({ initialDirectory, signal }),
      );
      settlements += 1;
      result = file === undefined ? "dismissed" : "imported";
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

    const importsAfter = await countEntries(published);
    const stagingCount = await countEntries(PickerTestHooks.importStagingDirectory);

    let uriIsFile = false;
    let uriOwned = false;
    let basename = "none";
    let size = "none";
    let type = "none";
    let hashMatch = false;
    let textMatch = false;

    if (file !== undefined) {
      this.owned.set(file.uri, file);
      uriIsFile = file.uri.startsWith("file://");
      uriOwned = file.uri.startsWith(published);
      basename = file.basename;
      size = String(file.size);
      type = file.type ?? "undefined";
      hashMatch = (await hashOf(file)) === AP2_FIXTURE.hash;

      try {
        textMatch = (await file.text()) === AP2_FIXTURE.text;
      } catch {
        textMatch = false;
      }
    }

    const originalIntact = source.exists && (await hashOf(source)) === AP2_FIXTURE.hash;

    let copyRemoved = false;

    if (file !== undefined) {
      try {
        await removeImport(file, published);
        this.owned.delete(file.uri);
        copyRemoved = !file.exists && (await countEntries(published)) === importsBefore;
      } catch {
        copyRemoved = false;
      }
    }

    const record: ImportRecord = {
      variant,
      entry,
      result,
      settlements,
      errorCode,
      uriIsFile,
      uriOwned,
      basename,
      size,
      type,
      hashMatch,
      textMatch,
      importsDelta: String(importsAfter - importsBefore),
      stagingEmpty: stagingCount === 0,
      originalIntact,
      copyRemoved,
    };

    // Newest first so the record that just settled renders directly under the buttons.
    this.records = [
      record,
      ...this.records.filter((r) => !(r.variant === variant && r.entry === entry)),
    ];

    return record;
  }

  async cleanup(): Promise<Array<string>> {
    const lines: Array<string> = [];

    for (const [uri, file] of this.owned) {
      try {
        await removeImport(file, PickerTestHooks.importPublishedDirectory);
        lines.push(`removed leftover copy: ${uri}`);
      } catch (error) {
        lines.push(
          `failed to remove ${uri}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    this.owned.clear();
    const directory = sourceDirectory();
    await directory.remove({ idempotent: true });

    return [`ap2 cleanup done: ${String(!directory.exists && this.owned.size === 0)}`, ...lines];
  }
}

export const importChecks = new PickerImportChecks();
