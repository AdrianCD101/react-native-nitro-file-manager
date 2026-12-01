import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import for the same reason as PickerDismissalChecks: the package subpath
// does not resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";

/**
 * AP-2 / P1 single-file import driver. Wraps the same `Picker.pickFile()` call the
 * manual buttons use, once with the mode omitted and once with `mode: 'copy'`, and
 * records what a recorded flow can assert on. The user selects the fixture in the
 * real system chooser; nothing here scripts the selection.
 *
 * Fixture: the driver seeds one owned `ap2/report.txt` (`First report fixture\n`,
 * 21 bytes, SHA-256 below, computed independently with node:crypto). On Android the
 * file lives under `cache/harness-saf/ap2/` so the example's Harness documents
 * provider exposes it in DocumentsUI as Harness › ap2 › report.txt. On iOS it lives
 * under `Documents/ap2/` so Files shows it under On My iPhone › NitroFileManagerExample.
 *
 * Every check is per request and renders under `import-check-<variant>-<entry>-<field>`
 * with a `<variant>/<entry>` text prefix, newest first, like the AP-1 driver. After
 * verification the driver removes the copy it received so that repeated runs leave the
 * published-import directory as they found it.
 */

export type ImportVariant = "default" | "copy";

export type ImportRecord = {
  variant: ImportVariant;
  entry: number;
  /** `imported`, `dismissed`, or `rejected: <code>`. */
  result: string;
  /** Times the request settled (resolve or reject). Must be exactly 1. */
  settlements: number;
  /** `none` or the FileSystemError code / message. */
  errorCode: string;
  /** Returned URI starts with `file://`. */
  uriIsFile: boolean;
  /** Returned URI lives inside the library's published-import directory. */
  uriOwned: boolean;
  /** Returned copy's basename. */
  basename: string;
  /** Returned copy's reported size. */
  size: string;
  /** Returned copy's reported MIME type. */
  type: string;
  /** SHA-256 of the copy equals the independently computed fixture hash. */
  hashMatch: boolean;
  /** `text()` of the copy equals the fixture text. */
  textMatch: boolean;
  /** Published-import entry count grew by exactly one. */
  importsDelta: string;
  /** Staging directory has no entries after the request settled. */
  stagingEmpty: boolean;
  /** Source fixture still exists with the same hash (copy, not move). */
  originalIntact: boolean;
  /** The copy was removed afterwards and the published count is back to its baseline. */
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

  return FileSystem.createDirectory(`${parent}ap2/`);
}

async function countEntries(uri: string): Promise<number> {
  const directory = FileSystem.createDirectory(uri);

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

/**
 * Remove an imported copy and the per-request folder the library created for it.
 * The library publishes each request under `<published>/<request-id>/<index>/<name>`
 * (observed on Android, September 18, 2026), so removing only the file would leave
 * two empty folders behind and the published entry count would never return to its
 * baseline. The request folder is owned by the request that received the copy, so
 * the caller can remove it along with the copy.
 */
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

  await FileSystem.createDirectory(`${published}${requestFolder}/`).remove({ idempotent: true });
}

/** Example-only driver. The surrounding PickerSection serializes every action. */
export class PickerImportChecks {
  private entries = new Map<ImportVariant, number>();
  private records: Array<ImportRecord> = [];
  /** Copies this driver received, including ones that failed verification. */
  private owned = new Map<string, File>();

  getRecords(): Array<ImportRecord> {
    return this.records;
  }

  /** Idempotent: (re)writes the owned fixture and verifies it independently. */
  async prepare(): Promise<Array<string>> {
    const directory = sourceDirectory();
    const parent = FileSystem.createDirectory(directory.parentUri ?? directory.uri);

    if (!parent.exists) {
      parent.create({ intermediates: true });
    }

    if (!directory.exists) {
      directory.create();
    }

    const file = FileSystem.createFile(`${directory.uri}${AP2_FIXTURE.name}`);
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

    const source = FileSystem.createFile(`${sourceDirectory().uri}${AP2_FIXTURE.name}`);
    const published = PickerTestHooks.importPublishedDirectory;
    const importsBefore = await countEntries(published);

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let file: File | undefined;

    // iOS: pin Files to the owned fixture folder so the flow needs no Files navigation.
    // Android ignores a directory the user has not picked before, so the flow navigates
    // DocumentsUI.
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

  /** Remove the owned fixture folder and any copy still tracked from this session. */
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
