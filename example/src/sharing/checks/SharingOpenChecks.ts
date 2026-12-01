import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import for the same reason as PickerDismissalChecks: the package subpath
// does not resolve through this example's Metro instance.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

/**
 * AS-20 open-with driver: no handler, then recovery with a supported file.
 *
 * Fixtures are owned and seeded on demand under `cache/as20/`:
 *
 * - `open-with.zip`: a valid empty ZIP (end-of-central-directory record only), 22 bytes,
 *   native MIME `application/zip`. On the Pixel_10 / API 37 emulator no installed
 *   activity handles `VIEW` for that content URI and type (checked with
 *   `cmd package query-activities` in the report), so `Sharing.open` must reject
 *   `noHandler` without presenting anything.
 * - `open-with.html`: `<!doctype html><title>Open with</title><h1>Open with owned HTML 20260918</h1>`,
 *   73 bytes, which Chrome and HTML Viewer both handle, so `Sharing.open` presents the
 *   system chooser and resolves with the chosen component.
 *
 * Each run renders per-request, testID-labelled rows prefixed `<kind>/<entry>` so a
 * recorded flow can assert exact values. Records render newest first.
 */

export type OpenCheckKind = "nohandler" | "recovery";

/** One later reading of the shared presentation gate, taken after the recipient returned. */
export type PresentationRecheck = { entry: number; held: boolean };

export type OpenCheckRecord = {
  kind: OpenCheckKind;
  entry: number;
  /** `handed-off`, `dismissed`, or `rejected: <code>`. */
  result: string;
  /** Times the request settled (resolve or reject). Must be exactly 1. */
  settlements: number;
  /** `none` or the FileSystemError code / message. */
  errorCode: string;
  /** Reported component for a handoff, or `none`. */
  activity: string;
  /** Whether the shared picker/sharing presentation gate is still held after settlement. */
  presentationHeld: boolean;
  /** Source file still exists with the expected size after the request. */
  originalIntact: boolean;
  /** Content URI the library exposes for this file (what a handler would receive). */
  contentUri: string;
};

export const AS20_FIXTURES = {
  zip: {
    name: "open-with.zip",
    // PK\x05\x06 followed by eighteen zero bytes: a valid, empty ZIP archive.
    base64: "UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==",
    size: 22,
  },
  html: {
    name: "open-with.html",
    text: "<!doctype html><title>Open with</title><h1>Open with owned HTML 20260918</h1>",
    size: 73,
  },
} as const;

function fixtureDirectory(): Directory {
  return FileSystem.createDirectory(`${FileSystem.cacheDirectory}as20/`);
}

function contentUriOf(file: File): string {
  try {
    return file.contentUri();
  } catch (error) {
    return `unavailable: ${messageOf(error)}`;
  }
}

function fixtureFile(kind: OpenCheckKind): File {
  const fixture = kind === "nohandler" ? AS20_FIXTURES.zip : AS20_FIXTURES.html;

  return FileSystem.createFile(`${fixtureDirectory().uri}${fixture.name}`);
}

/** Example-only driver. The surrounding SharingSection serializes every action. */
export class SharingOpenChecks {
  private entries = new Map<OpenCheckKind, number>();
  private records: Array<OpenCheckRecord> = [];
  private rechecks: Array<PresentationRecheck> = [];

  getRecords(): Array<OpenCheckRecord> {
    return this.records;
  }

  getRechecks(): Array<PresentationRecheck> {
    return this.rechecks;
  }

  /**
   * Read the presentation gate again. `open` resolves on the chooser selection while the
   * recipient is still in front (AS-12), so the record's `presentationHeld` can be true at
   * settlement; this reading, taken after the user returned, proves the slot was released.
   */
  async recheckPresentation(): Promise<PresentationRecheck> {
    let held: boolean;

    try {
      held = await PickerTestHooks.hasPresentation();
    } catch {
      held = true;
    }

    const recheck = { entry: this.rechecks.length + 1, held };
    this.rechecks = [recheck, ...this.rechecks];

    return recheck;
  }

  /** Idempotent: (re)writes both owned fixtures and verifies their sizes. */
  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const zip = FileSystem.createFile(`${directory.uri}${AS20_FIXTURES.zip.name}`);
    await zip.writeBase64(AS20_FIXTURES.zip.base64);
    const html = FileSystem.createFile(`${directory.uri}${AS20_FIXTURES.html.name}`);
    await html.writeText(AS20_FIXTURES.html.text);

    const zipOk = zip.exists && zip.size === AS20_FIXTURES.zip.size;
    const htmlOk = html.exists && html.size === AS20_FIXTURES.html.size;

    return [
      `as20 fixtures ready: ${String(zipOk && htmlOk)}`,
      `zip size: ${String(zip.size)} type: ${zip.type ?? "undefined"}`,
      `html size: ${String(html.size)} type: ${html.type ?? "undefined"}`,
      contentUriOf(zip),
    ];
  }

  async run(kind: OpenCheckKind): Promise<OpenCheckRecord> {
    const entry = (this.entries.get(kind) ?? 0) + 1;
    this.entries.set(kind, entry);

    const file = fixtureFile(kind);

    const expectedSize = kind === "nohandler" ? AS20_FIXTURES.zip.size : AS20_FIXTURES.html.size;

    let settlements = 0;
    let result: string;
    let errorCode = "none";
    let activity = "none";

    try {
      const outcome = await Sharing.open(file);
      settlements += 1;
      result = outcome.outcome;
      activity = outcome.activity ?? "none";
    } catch (error) {
      settlements += 1;
      errorCode = error instanceof FileSystemError ? error.code : messageOf(error);
      result = `rejected: ${errorCode}`;
    }

    let presentationHeld: boolean;

    try {
      presentationHeld = await PickerTestHooks.hasPresentation();
    } catch {
      presentationHeld = true;
    }

    const record: OpenCheckRecord = {
      kind,
      entry,
      result,
      settlements,
      errorCode,
      activity,
      presentationHeld,
      originalIntact: file.exists && file.size === expectedSize,
      contentUri: contentUriOf(file),
    };

    this.records = [record, ...this.records.filter((r) => !(r.kind === kind && r.entry === entry))];

    return record;
  }

  /** Remove the owned fixture folder. */
  async cleanup(): Promise<Array<string>> {
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });

    return [`as20 cleanup done: ${String(!directory.exists)}`];
  }
}

export const openChecks = new SharingOpenChecks();
