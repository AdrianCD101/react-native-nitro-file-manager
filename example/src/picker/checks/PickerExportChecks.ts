import { Platform } from "react-native";
import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { AP2_FIXTURE } from "./PickerImportChecks";

// AP-21 export. The person picks the destination in the real chooser (nothing scripts it), and
// the driver removes what it received so repeat runs leave that destination as they found it.

export type ExportVariant = "default" | "renamed";

export type ExportRecord = {
  variant: ExportVariant;
  entry: number;
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  uri: string;
  destinationFree: string;
  uriScheme: string;
  basename: string;
  size: string;
  type: string;
  hashMatch: boolean;
  textMatch: boolean;
  // A copy, not a move.
  sourceIntact: boolean;
  stagingEmpty: boolean;
  appendReadback: boolean;
  destinationRemoved: boolean;
};

function sourceDirectory(): Directory {
  const parent =
    Platform.OS === "android"
      ? `${FileSystem.cacheDirectory}harness-saf/`
      : FileSystem.documentDirectory;

  return FileSystem.directory(`${parent}ap21/`);
}

// iOS only: Files opens here. Android's chooser ignores a directory the user has not picked.
// A leftover would make Files rename the export, so each leg checks the name is free first.
function destinationDirectory(): Directory | undefined {
  if (Platform.OS !== "ios") {
    return undefined;
  }

  return FileSystem.directory(`${FileSystem.documentDirectory}ap21-dest/`);
}

const PROPOSED_NAMES: Record<ExportVariant, string> = {
  default: AP2_FIXTURE.name,
  renamed: "nitro-export.txt",
};

function androidDestinationFile(variant: ExportVariant): File | undefined {
  const downloads = FileSystem.downloadDirectory;

  if (downloads === undefined) {
    return undefined;
  }

  return FileSystem.file(`${downloads}${PROPOSED_NAMES[variant]}`);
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

// The screen serializes every action.
export class PickerExportChecks {
  private entries = new Map<ExportVariant, number>();
  private records: Array<ExportRecord> = [];
  // Includes destinations that failed verification.
  private owned = new Map<string, File>();

  getRecords(): Array<ExportRecord> {
    return this.records;
  }

  // iOS: the owned `ap21-dest` folder. Android: the public Downloads directory.
  private destinationFreeFor(variant: ExportVariant): string {
    const owned = destinationDirectory();

    if (owned !== undefined) {
      return String(!FileSystem.file(`${owned.uri}${PROPOSED_NAMES[variant]}`).exists);
    }

    const downloads = androidDestinationFile(variant);

    return String(downloads !== undefined && !downloads.exists);
  }

  // Android cannot remove a stale Downloads document by path (scoped storage): a leftover fails.
  destinationFree(): Record<ExportVariant, string> {
    return {
      default: this.destinationFreeFor("default"),
      renamed: this.destinationFreeFor("renamed"),
    };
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

    const source = FileSystem.file(`${sourceDirectory().uri}${AP2_FIXTURE.name}`);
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
