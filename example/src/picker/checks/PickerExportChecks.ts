import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import for the same reason as PickerImportChecks: the package subpath
// does not resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { AP2_FIXTURE } from "./PickerImportChecks";

/**
 * AP-21 / E1 export driver. Wraps the same `Picker.exportFile()` call the manual
 * buttons use, once with the destination name left to the source's basename and
 * once with a `suggestedName`, and records what a recorded flow can assert on.
 * The user picks the real destination in the system "save to" chooser; nothing
 * here scripts the destination the way `PickerTestHooks.scriptNextSelection`
 * scripts an import selection.
 *
 * Fixture: the driver seeds one owned `ap21/report.txt` (reusing `AP2_FIXTURE`'s
 * text, size, and independently computed SHA-256 from `PickerImportChecks`). On
 * Android the file lives under `cache/harness-saf/ap21/` so the example's Harness
 * documents provider exposes it in DocumentsUI as Harness › ap21 › report.txt. On
 * iOS it lives under `Documents/ap21/` so Files shows it under On My iPhone ›
 * NitroFileManagerExample › ap21.
 *
 * Every check is per request and renders under `export-check-<variant>-<entry>-<field>`
 * with a `<variant>/<entry>` text prefix, newest first, like the AP-2 driver. After
 * verification the driver appends to the destination and re-reads it back, then
 * removes the destination it received so repeated runs leave the real chooser
 * destination as they found it.
 */

export type ExportVariant = "default" | "renamed";

export type ExportRecord = {
  variant: ExportVariant;
  entry: number;
  /** `exported`, `dismissed`, or `rejected: <code>`. */
  result: string;
  /** Times the request settled (resolve or reject). Must be exactly 1. */
  settlements: number;
  /** `none` or the FileSystemError code / message. */
  errorCode: string;
  /** Returned destination's URI, or `none`. */
  uri: string;
  /** `true` when no file with the proposed name existed in the destination before the export (iOS: the owned `ap21-dest` folder; Android: public Downloads). */
  destinationFree: string;
  /** `content`, `file`, or `none`, parsed from the returned URI. */
  uriScheme: string;
  /** Returned destination's basename. */
  basename: string;
  /** Returned destination's reported size. */
  size: string;
  /** Returned destination's reported MIME type. */
  type: string;
  /** SHA-256 of the destination equals the independently computed fixture hash. */
  hashMatch: boolean;
  /** `text()` of the destination equals the fixture text. */
  textMatch: boolean;
  /** Source fixture still exists with the same hash (a copy, not a move). */
  sourceIntact: boolean;
  /** Staging directory has no entries after the request settled. */
  stagingEmpty: boolean;
  /** Appending to the destination and reading it back reflects the appended text. */
  appendReadback: boolean;
  /** The destination was removed afterwards and no longer exists. */
  destinationRemoved: boolean;
};

function sourceDirectory(): Directory {
  const parent =
    Platform.OS === "android"
      ? `${FileSystem.cacheDirectory}harness-saf/`
      : FileSystem.documentDirectory;

  return FileSystem.createDirectory(`${parent}ap21/`);
}

/**
 * iOS only: the owned destination folder the Files save dialog opens in
 * (`initialDirectory`), so the flow needs no Files navigation. Prepare recreates it
 * empty, and each leg checks the proposed name is free there before exporting, so a
 * leftover can never make Files rename the export. Android has no equivalent: the
 * chooser ignores a directory the user has not picked, so the flow navigates to
 * Downloads and the name-free check reads the public Downloads directory instead
 * (`androidDestinationFile`).
 */
function destinationDirectory(): Directory | undefined {
  if (Platform.OS !== "ios") {
    return undefined;
  }

  return FileSystem.createDirectory(`${FileSystem.documentDirectory}ap21-dest/`);
}

const PROPOSED_NAMES: Record<ExportVariant, string> = {
  default: AP2_FIXTURE.name,
  renamed: "nitro-export.txt",
};

/** Android: the public Downloads document the save-to chooser would create for `variant`. */
function androidDestinationFile(variant: ExportVariant): File | undefined {
  const downloads = FileSystem.downloadDirectory;

  if (downloads === undefined) {
    return undefined;
  }

  return FileSystem.createFile(`${downloads}${PROPOSED_NAMES[variant]}`);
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

function schemeOf(uri: string): string {
  if (uri.startsWith("content://")) {
    return "content";
  }

  if (uri.startsWith("file://")) {
    return "file";
  }

  return "none";
}

const APPENDED_TEXT = "appended by export check\n";

/** Example-only driver. The surrounding PickerSection serializes every action. */
export class PickerExportChecks {
  private entries = new Map<ExportVariant, number>();
  private records: Array<ExportRecord> = [];
  /** Destinations this driver received, including ones that failed verification. */
  private owned = new Map<string, File>();

  getRecords(): Array<ExportRecord> {
    return this.records;
  }

  /** iOS: the owned `ap21-dest` folder. Android: the public Downloads directory. */
  private destinationFreeFor(variant: ExportVariant): string {
    const owned = destinationDirectory();

    if (owned !== undefined) {
      return String(!FileSystem.createFile(`${owned.uri}${PROPOSED_NAMES[variant]}`).exists);
    }

    const downloads = androidDestinationFile(variant);

    return String(downloads !== undefined && !downloads.exists);
  }

  /**
   * Whether each leg's proposed name is free in its destination right now. The screen renders
   * these next to the buttons and refreshes them after every leg. Expected `true`, computed
   * here, never read back from the library's export result. Android cannot remove a stale
   * Downloads document by path (scoped storage), so a leftover reads `false` and the flow fails.
   */
  destinationFree(): Record<ExportVariant, string> {
    return {
      default: this.destinationFreeFor("default"),
      renamed: this.destinationFreeFor("renamed"),
    };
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

    const destination = destinationDirectory();
    let destinationEmpty = "not owned";

    if (destination !== undefined) {
      await destination.remove({ idempotent: true });
      destination.create();
      destinationEmpty = String(destination.exists && (await destination.list()).length === 0);
    }

    return [
      `ap21 fixture ready: ${String(ready)}`,
      file.uri,
      `source size: ${String(file.size)}`,
      `source sha256 match: ${String(hash === AP2_FIXTURE.hash)}`,
      `destination empty: ${destinationEmpty}`,
      Platform.OS === "android"
        ? "Save into Downloads in the system chooser."
        : "Files opens in ap21-dest; tap Save.",
    ];
  }

  async run(
    variant: ExportVariant,
    pick: <T>(start: (signal: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<ExportRecord> {
    const entry = (this.entries.get(variant) ?? 0) + 1;
    this.entries.set(variant, entry);

    const source = FileSystem.createFile(`${sourceDirectory().uri}${AP2_FIXTURE.name}`);
    const initialDirectory = destinationDirectory();

    const destinationFree = this.destinationFreeFor(variant);

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let exported: File | undefined;

    try {
      exported = await pick((signal) =>
        variant === "renamed"
          ? Picker.exportFile(source, {
              suggestedName: "nitro-export.txt",
              initialDirectory,
              signal,
            })
          : Picker.exportFile(source, { initialDirectory, signal }),
      );
      settlements += 1;
      result = exported === undefined ? "dismissed" : "exported";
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

    const stagingCount = await countEntries(PickerTestHooks.importStagingDirectory);

    let uri = "none";
    let uriScheme = "none";
    let basename = "none";
    let size = "none";
    let type = "none";
    let hashMatch = false;
    let textMatch = false;

    if (exported !== undefined) {
      this.owned.set(exported.uri, exported);
      uri = exported.uri;
      uriScheme = schemeOf(exported.uri);
      basename = exported.basename;
      size = String(exported.size);
      type = exported.type ?? "undefined";
      hashMatch = (await hashOf(exported)) === AP2_FIXTURE.hash;

      try {
        textMatch = (await exported.text()) === AP2_FIXTURE.text;
      } catch {
        textMatch = false;
      }
    }

    const sourceIntact = source.exists && (await hashOf(source)) === AP2_FIXTURE.hash;

    let appendReadback = false;

    if (exported !== undefined) {
      try {
        await exported.writeText(APPENDED_TEXT, { append: true });
        appendReadback = (await exported.text()) === AP2_FIXTURE.text + APPENDED_TEXT;
      } catch {
        appendReadback = false;
      }
    }

    let destinationRemoved = false;

    if (exported !== undefined) {
      try {
        await exported.remove({ idempotent: true });
        destinationRemoved = !exported.exists;

        if (destinationRemoved) {
          this.owned.delete(exported.uri);
        }
      } catch {
        destinationRemoved = false;
      }
    }

    const record: ExportRecord = {
      variant,
      entry,
      result,
      settlements,
      errorCode,
      uri,
      destinationFree,
      uriScheme,
      basename,
      size,
      type,
      hashMatch,
      textMatch,
      sourceIntact,
      stagingEmpty: stagingCount === 0,
      appendReadback,
      destinationRemoved,
    };

    // Newest first so the record that just settled renders directly under the buttons.
    this.records = [
      record,
      ...this.records.filter((r) => !(r.variant === variant && r.entry === entry)),
    ];

    return record;
  }

  /** Remove the owned fixture folder and any destination still tracked from this session. */
  async cleanup(): Promise<Array<string>> {
    const lines: Array<string> = [];

    for (const [uri, file] of this.owned) {
      try {
        await file.remove({ idempotent: true });
        lines.push(`removed leftover destination: ${uri}`);
      } catch (error) {
        lines.push(
          `failed to remove ${uri}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    this.owned.clear();
    const directory = sourceDirectory();
    await directory.remove({ idempotent: true });
    await destinationDirectory()?.remove({ idempotent: true });

    return [`ap21 cleanup done: ${String(!directory.exists && this.owned.size === 0)}`, ...lines];
  }
}

export const exportChecks = new PickerExportChecks();
