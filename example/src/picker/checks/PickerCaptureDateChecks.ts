import { Platform } from "react-native";
import { FileSystem, FileSystemError, Gallery, Picker } from "react-native-nitro-file-manager";
import type { CaptureDate, CaptureLocation, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { GalleryTestHooks, PickerTestHooks } from "../../../../test-hooks/testing";
import type { PickStarter } from "../usePickerRunner";
import { captureDateFixture } from "./captureDateFixture";

// AP-25 (ADR-0045, ADR-0046). The fixture is saved to the media library and picked back through the
// system photo picker, so the verdicts show whether the picker's copy keeps the EXIF date and location.

export type CaptureDateVariant = "single" | "requested" | "several";

// match/differs: the one picked photo against the fixture date; read: every copy's date settled.
export type CaptureDateVerdict = "match" | "differs" | "read" | "failed" | "none";

// kept/removed/differs: the one picked photo against the fixture location; read: every copy's settled.
export type CaptureLocationVerdict = "kept" | "removed" | "differs" | "read" | "failed" | "none";

export type CaptureDateRecord = {
  variant: CaptureDateVariant;
  entry: number;
  result: string;
  dates: string;
  dateVerdict: CaptureDateVerdict;
  locations: string;
  locationVerdict: CaptureLocationVerdict;
};

const VARIANTS: Record<CaptureDateVariant, (pick: PickStarter) => Promise<Array<File>>> = {
  single: async (pick) => {
    const file = await pick((signal) => Picker.pickMediaFile({ kinds: ["image"], signal }));

    return file === undefined ? [] : [file];
  },
  requested: async (pick) => {
    const file = await pick((signal) =>
      Picker.pickMediaFile({ kinds: ["image"], android: { requestLocation: true }, signal }),
    );

    return file === undefined ? [] : [file];
  },
  several: (pick) =>
    pick((signal) => Picker.pickMediaFiles({ kinds: ["image"], limit: 5, signal })),
};

function describeDate(date: CaptureDate | undefined): string {
  if (date === undefined) {
    return "no capture date";
  }

  return date.offset === undefined
    ? `${date.local} (no offset)`
    : `${date.local}${date.offset} = ${new Date(date.epochMs).toISOString()}`;
}

function describeLocation(location: CaptureLocation | undefined): string {
  return location === undefined
    ? "no location"
    : `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
}

function describeEach<Value>(
  files: Array<File>,
  results: Array<PromiseSettledResult<Value>>,
  describe: (value: Value) => string,
): string {
  if (files.length === 0) {
    return "none";
  }

  return results
    .map((result, index) => {
      const text =
        result.status === "fulfilled"
          ? describe(result.value)
          : `rejected: ${result.reason instanceof FileSystemError ? result.reason.code : String(result.reason)}`;

      return `${files[index]?.basename}: ${text}`;
    })
    .join(" | ");
}

function sameDate(left: CaptureDate | undefined, right: CaptureDate): boolean {
  return (
    left !== undefined &&
    left.local === right.local &&
    left.offset === right.offset &&
    left.epochMs === right.epochMs
  );
}

// EXIF stores degrees as fractions, so the decimals come back rounded.
function sameLocation(left: CaptureLocation, right: CaptureLocation): boolean {
  return (
    Math.abs(left.latitude - right.latitude) < 0.0001 &&
    Math.abs(left.longitude - right.longitude) < 0.0001
  );
}

function verdictOf<Value, Verdict>(
  variant: CaptureDateVariant,
  results: Array<PromiseSettledResult<Value>>,
  compareWithFixture: (value: Value) => Verdict,
): Verdict | "read" | "failed" | "none" {
  const [only] = results;

  if (only === undefined) {
    return "none";
  }

  if (only.status === "rejected" || results.some((result) => result.status === "rejected")) {
    return "failed";
  }

  return variant === "several" ? "read" : compareWithFixture(only.value);
}

function compareDate(date: CaptureDate | undefined): "match" | "differs" {
  return sameDate(date, captureDateFixture.date) ? "match" : "differs";
}

function compareLocation(location: CaptureLocation | undefined): "kept" | "removed" | "differs" {
  if (location === undefined) {
    return "removed";
  }

  return sameLocation(location, captureDateFixture.location) ? "kept" : "differs";
}

// iOS keeps the location. Android removes it unless requested, and then the person decides.
function isWrongLocation({ variant, locationVerdict }: CaptureDateRecord): boolean {
  return Platform.OS === "ios"
    ? locationVerdict === "removed"
    : locationVerdict === "kept" && variant !== "requested";
}

let fixtureSequence = 0;

export class PickerCaptureDateChecks {
  private records: Array<CaptureDateRecord> = [];
  private copies: Array<File> = [];
  private entries = 0;
  private fixtureSave: Promise<void> | undefined;
  private fixtureIdentifier: string | undefined;
  private activeRun: Promise<CaptureDateRecord> | undefined;

  run(variant: CaptureDateVariant, pick: PickStarter): Promise<CaptureDateRecord> {
    this.activeRun = this.runCheck(variant, pick);

    return this.activeRun;
  }

  private async runCheck(
    variant: CaptureDateVariant,
    pick: PickStarter,
  ): Promise<CaptureDateRecord> {
    this.entries += 1;
    let files: Array<File> = [];
    let result: string;

    try {
      files = await VARIANTS[variant](pick);
      result = files.length === 0 ? "dismissed" : `imported ${files.length}`;
    } catch (error) {
      result = `rejected: ${error instanceof FileSystemError ? error.code : String(error)}`;
    }

    this.copies.push(...files);
    const dates = await Promise.allSettled(files.map((file) => file.captureDate()));
    const locations = await Promise.allSettled(files.map((file) => file.captureLocation()));

    const record: CaptureDateRecord = {
      variant,
      entry: this.entries,
      result,
      dates: describeEach(files, dates, describeDate),
      dateVerdict: verdictOf(variant, dates, compareDate),
      locations: describeEach(files, locations, describeLocation),
      locationVerdict: verdictOf(variant, locations, compareLocation),
    };

    this.records = [record, ...this.records];

    return record;
  }

  /** pass once the test photo matched; fail once any pick failed, differed or had the wrong location. */
  getSummary(): "pass" | "fail" | "pending" {
    const verdicts = new Set(
      this.records.flatMap((record) => [record.dateVerdict, record.locationVerdict]),
    );

    if (
      verdicts.has("differs") ||
      verdicts.has("failed") ||
      this.records.some((record) => isWrongLocation(record))
    ) {
      return "fail";
    }

    return verdicts.has("match") ? "pass" : "pending";
  }

  getRecords(): Array<CaptureDateRecord> {
    return this.records;
  }

  async prepare(): Promise<Array<string>> {
    this.fixtureSave = this.saveFixture();
    await this.fixtureSave;

    return [
      "ap25 fixture ready: orange JPEG dated 2030-06-15 09:30 +09:30, taken at 1.557, 110.344",
    ];
  }

  private async saveFixture(): Promise<void> {
    if (Platform.OS === "ios" && GalleryTestHooks.readAuthorization !== "authorized") {
      throw new Error("Grant the example app full Photos access before seeding the AP-25 fixture.");
    }

    fixtureSequence += 1;

    const directory = FileSystem.directory(
      `${FileSystem.cacheDirectory}ap25-${Date.now()}-${fixtureSequence}/`,
    );

    directory.create();

    try {
      const image = directory.createFile("ap25-orange.jpg");
      await image.writeBase64(captureDateFixture.base64);

      this.fixtureIdentifier = await Gallery.save(image);
    } finally {
      await directory.remove({ idempotent: true });
    }
  }

  async cleanup(): Promise<Array<string>> {
    // The runner aborts the picker on unmount; native settlement may still return a copy.
    await this.activeRun?.catch(() => undefined);
    await this.fixtureSave?.catch(() => undefined);
    const root = PickerTestHooks.importPublishedDirectory;
    const requests = new Set(this.copies.map((copy) => copy.uri.slice(root.length).split("/")[0]));
    this.copies = [];

    try {
      for (const request of requests) {
        if (request) {
          await FileSystem.directory(`${root}${request}/`).remove({ idempotent: true });
        }
      }
    } finally {
      if (this.fixtureIdentifier !== undefined) {
        await GalleryTestHooks.deleteAssets([this.fixtureIdentifier]);
      }
    }

    return [`removed ${requests.size} import folders`];
  }
}
