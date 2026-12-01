import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// The package-name subpath (`react-native-nitro-file-manager/src/testing`, used by the
// harness suites) does not resolve through this example app's Metro instance: there is no
// node_modules symlink for the workspace package, so Metro's haste-style monorepo
// resolution finds the package root but not an arbitrary subpath beneath it. The relative
// import reaches the same file without a metro.config.js change.
import { PickerTestHooks } from "../../../../test-hooks/testing";

/**
 * AP-1 / P6 dismissal driver: per-request, stable, testID-labelled checks for a
 * chooser the user cancels through the real system UI. This does not script the
 * chooser (there is no selection to fake); it wraps the same `pick()` call the
 * manual buttons use and records the invariants a recorded flow can assert on:
 *
 * - the exact settled result (`undefined` for single-file/directory, `[]` for multi)
 * - the request settled exactly once (no double resolution/rejection race)
 * - no error, and specifically no `cancelled` rejection, on plain dismissal
 * - the import-published directory's entry count is unchanged
 * - the import-staging directory is empty
 *
 * Every check is repeated on re-entry (running the same kind a second time) so a
 * recorded flow can assert both dismissals independently. Values render with
 * stable `testID`s under `dismiss-check-<kind>-<entry>-<field>`.
 */

export type DismissalKind = "single" | "multiple" | "directory";

/** What a picker request can settle with when the user dismisses or selects. */
export type PickOutcome = File | Array<File> | Directory | undefined;

export type DismissalRecord = {
  kind: DismissalKind;
  entry: number;
  /** Exact rendered result: `undefined`, `[]`, or an unexpected non-dismissal value. */
  result: string;
  /** Number of times this request settled (resolve or reject). Must be exactly 1. */
  settlements: number;
  /** `none` when no rejection occurred; otherwise the FileSystemError code, e.g. `cancelled`. */
  errorCode: string;
  /** Published-import entry count immediately before opening the chooser. */
  importsBefore: number;
  /** Published-import entry count immediately after the chooser settles. */
  importsAfter: number;
  /** `true` when `importsAfter === importsBefore`. Assert this directly: it holds
   *  regardless of what earlier runs left in the published-import directory. */
  importsUnchanged: boolean;
  /** `true` when the staging directory has zero entries after the chooser settles. */
  stagingEmpty: boolean;
};

async function countEntries(uri: string): Promise<number> {
  const directory = FileSystem.createDirectory(uri);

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

/** Example-only driver. The surrounding PickerSection serializes every action. */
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

  /**
   * Run one dismissal check. `start` should call the picker (e.g.
   * `pick((signal) => Picker.pickFile({ signal }))`) and resolve/reject exactly
   * like the real request; the user cancels the real system chooser while this
   * awaits it.
   */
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

    // Newest first: the record that just settled renders directly under the buttons,
    // so a recorded flow can await it without scrolling past earlier entries.
    this.records = [record, ...this.records.filter((r) => !(r.kind === kind && r.entry === entry))];

    return record;
  }
}

export const dismissalChecks = new PickerDismissalChecks();
