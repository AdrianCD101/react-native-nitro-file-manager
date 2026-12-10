import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { PickerTestHooks } from "../../../../test-hooks/testing";
import { messageOf } from "../../driverSupport";

// AS-20 open-with. No activity on the Pixel_10 emulator handles VIEW for the ZIP, so it must
// reject `noHandler` unpresented; Chrome and HTML Viewer both take the HTML, so it presents.

export type OpenCheckKind = "nohandler" | "recovery";

export type PresentationRecheck = { entry: number; held: boolean };

export type OpenCheckRecord = {
  kind: OpenCheckKind;
  entry: number;
  result: string;
  // Must be exactly 1.
  settlements: number;
  errorCode: string;
  activity: string;
  presentationHeld: boolean;
  originalIntact: boolean;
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
  return FileSystem.directory(`${FileSystem.cacheDirectory}as20/`);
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

  return FileSystem.file(`${fixtureDirectory().uri}${fixture.name}`);
}

// The screen serializes every action.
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

  // `open` resolves while the recipient is still in front (AS-12), so only this later reading
  // proves the presentation slot was released.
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

  async prepare(): Promise<Array<string>> {
    const directory = fixtureDirectory();

    if (!directory.exists) {
      directory.create();
    }

    const zip = FileSystem.file(`${directory.uri}${AS20_FIXTURES.zip.name}`);
    await zip.writeBase64(AS20_FIXTURES.zip.base64);
    const html = FileSystem.file(`${directory.uri}${AS20_FIXTURES.html.name}`);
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
      const outcome = await Sharing.openWith(file);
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

  async cleanup(): Promise<Array<string>> {
    const directory = fixtureDirectory();
    await directory.remove({ idempotent: true });

    return [`as20 cleanup done: ${String(!directory.exists)}`];
  }
}

export const openChecks = new SharingOpenChecks();
