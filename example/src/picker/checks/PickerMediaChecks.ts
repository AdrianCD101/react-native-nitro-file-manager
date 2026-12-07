import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { File, MediaKind } from "react-native-nitro-file-manager";

// Relative import for the same reason as PickerDismissalChecks: the package subpath
// does not resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import type { PickStarter } from "../usePickerRunner";

/**
 * AP-24 media library import driver (ADR-0043). Each run opens the real photo picker through
 * `Picker.pickMediaFile` or `pickMediaFiles`; the tester chooses from the device's own photos
 * and videos, so there is no fixture to seed. The driver records what came back, when
 * `onImportStart` fired, and whether staging is empty, then keeps the copies until the screen
 * closes, so a tester can check that an iPhone photo stays HEIC and a Live Photo arrives as a
 * still. Records render under `media-check-<variant>-<entry>-<field>`, newest first.
 */

export type MediaVariant = "single" | "limit3" | "videos";

export type MediaRecord = {
  variant: MediaVariant;
  entry: number;
  /** `imported N`, `dismissed`, or `rejected: <code>`. */
  result: string;
  /** Times the request settled. Must be exactly 1. */
  settlements: number;
  /** The counts `onImportStart` reported, comma-separated, or `none`. */
  importStarts: string;
  /** Milliseconds from `onImportStart` to settlement, or `n/a`. */
  importMs: string;
  /** `basename · type · size` per copy. */
  files: string;
  /** Every copy lives inside the library's published-import directory. */
  owned: boolean;
  /** Staging has no entries after the request settled. */
  stagingEmpty: boolean;
};

const VARIANTS: Record<
  MediaVariant,
  (pick: PickStarter, onImportStart: (count: number) => void) => Promise<Array<File>>
> = {
  single: async (pick, onImportStart) => {
    const file = await pick((signal) => Picker.pickMediaFile({ onImportStart, signal }));

    return file === undefined ? [] : [file];
  },
  limit3: (pick, onImportStart) =>
    pick((signal) => Picker.pickMediaFiles({ limit: 3, onImportStart, signal })),
  videos: (pick, onImportStart) =>
    pick((signal) =>
      Picker.pickMediaFiles({ kinds: ["video"] satisfies Array<MediaKind>, onImportStart, signal }),
    ),
};

async function stagingEmpty(): Promise<boolean> {
  const staging = FileSystem.directory(PickerTestHooks.importStagingDirectory);

  return !staging.exists || (await staging.list()).length === 0;
}

function describeFile(file: File): string {
  return `${file.basename} · ${file.type ?? "unknown type"} · ${file.size ?? "?"} bytes`;
}

class PickerMediaChecks {
  private records: Array<MediaRecord> = [];
  private copies: Array<File> = [];
  private entries = 0;

  async run(variant: MediaVariant, pick: PickStarter): Promise<MediaRecord> {
    this.entries += 1;
    const starts: Array<number> = [];
    let startedAt: number | undefined;
    let settlements = 0;
    let result: string;
    let files: Array<File> = [];

    try {
      files = await VARIANTS[variant](pick, (count) => {
        starts.push(count);
        startedAt = Date.now();
      });
      settlements += 1;
      result = files.length === 0 ? "dismissed" : `imported ${files.length}`;
    } catch (error) {
      settlements += 1;
      result = `rejected: ${error instanceof FileSystemError ? error.code : String(error)}`;
    }

    this.copies.push(...files);
    const root = PickerTestHooks.importPublishedDirectory;

    const record: MediaRecord = {
      variant,
      entry: this.entries,
      result,
      settlements,
      importStarts: starts.length === 0 ? "none" : starts.join(","),
      importMs: startedAt === undefined ? "n/a" : String(Date.now() - startedAt),
      files: files.length === 0 ? "none" : files.map(describeFile).join(" | "),
      owned: files.every((file) => file.uri.startsWith(root)),
      stagingEmpty: await stagingEmpty(),
    };

    this.records = [record, ...this.records];

    return record;
  }

  getRecords(): Array<MediaRecord> {
    return this.records;
  }

  prepare(): Promise<Array<string>> {
    return Promise.resolve([
      "ready: no fixture; choose from the device's own photos and videos",
      "copies stay until this screen closes, then they are removed",
    ]);
  }

  /** Removes every copy this screen received, request folder included. */
  async cleanup(): Promise<Array<string>> {
    const root = PickerTestHooks.importPublishedDirectory;
    const requests = new Set(this.copies.map((copy) => copy.uri.slice(root.length).split("/")[0]));
    this.copies = [];

    for (const request of requests) {
      if (request) {
        await FileSystem.directory(`${root}${request}/`).remove({ idempotent: true });
      }
    }

    return [`removed ${requests.size} import folders`];
  }
}

export const mediaChecks = new PickerMediaChecks();
