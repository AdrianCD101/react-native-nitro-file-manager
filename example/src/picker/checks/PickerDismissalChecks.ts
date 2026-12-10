import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: with no node_modules symlink for the package, Metro cannot resolve subpaths.
import { PickerTestHooks } from "../../../../test-hooks/testing";

// AP-1 dismissal. Nothing scripts the chooser: the person cancels the real system UI.

export type DismissalKind = "single" | "multiple" | "directory";

export type PickOutcome = File | Array<File> | Directory | undefined;

export type DismissalRecord = {
  kind: DismissalKind;
  entry: number;
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  importsBefore: number;
  importsAfter: number;
  // Assert this: it holds whatever earlier runs left in the published-import directory.
  importsUnchanged: boolean;
  stagingEmpty: boolean;
};

async function countEntries(uri: string): Promise<number> {
  const directory = FileSystem.directory(uri);

  if (!directory.exists) {
    return 0;
  }

  return (await directory.list()).length;
}

function describeResult(kind: DismissalKind, value: PickOutcome): string {
  if (kind === "multiple") {
    return Array.isArray(value) && value.length === 0
      ? "[]"
      : `unexpected: ${JSON.stringify(value)}`;
  }

  return value === undefined ? "undefined" : `unexpected: ${JSON.stringify(value)}`;
}

// The screen serializes every action.
export class PickerDismissalChecks {
  private entries = new Map<DismissalKind, number>();
  private records: Array<DismissalRecord> = [];

  getRecords(): Array<DismissalRecord> {
    return this.records;
  }

  reset(): void {
    this.entries.clear();
    this.records = [];
  }

  async run(kind: DismissalKind, start: () => Promise<PickOutcome>): Promise<DismissalRecord> {
    const entry = (this.entries.get(kind) ?? 0) + 1;
    this.entries.set(kind, entry);

    const importsBefore = await countEntries(PickerTestHooks.importPublishedDirectory);
    let settlements = 0;
    let result: string;
    let errorCode = "none";

    try {
      const value = await start();
      settlements += 1;
      result = describeResult(kind, value);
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

    const importsAfter = await countEntries(PickerTestHooks.importPublishedDirectory);
    const stagingCount = await countEntries(PickerTestHooks.importStagingDirectory);

    const record: DismissalRecord = {
      kind,
      entry,
      result,
      settlements,
      errorCode,
      importsBefore,
      importsAfter,
      importsUnchanged: importsAfter === importsBefore,
      stagingEmpty: stagingCount === 0,
    };

    // Newest first, so a flow can await the record without scrolling past earlier ones.
    this.records = [record, ...this.records.filter((r) => !(r.kind === kind && r.entry === entry))];

    return record;
  }
}

export const dismissalChecks = new PickerDismissalChecks();
