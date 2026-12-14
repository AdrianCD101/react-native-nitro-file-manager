import { Platform } from "react-native";
import { FileSystem, FileSystemError, Gallery, Picker } from "react-native-nitro-file-manager";
import type { CaptureDate, File } from "react-native-nitro-file-manager";

// Relative import: the package subpath does not resolve through this example's Metro.
import { GalleryTestHooks, PickerTestHooks } from "../../../../test-hooks/testing";
import type { PickStarter } from "../usePickerRunner";
import { captureDateFixture } from "./captureDateFixture";

// AP-25 (ADR-0045). The fixture is saved to the media library and picked back through the system
// photo picker, so the verdict shows whether the picker's copy keeps the EXIF date.

export type CaptureDateVariant = "single" | "several";

// match/differs: the one picked photo against the fixture date; read: every copy's date settled.
export type CaptureDateVerdict = "match" | "differs" | "read" | "failed" | "none";

export type CaptureDateRecord = {
  variant: CaptureDateVariant;
  entry: number;
  result: string;
  dates: string;
  verdict: CaptureDateVerdict;
};

const VARIANTS: Record<CaptureDateVariant, (pick: PickStarter) => Promise<Array<File>>> = {
  single: async (pick) => {
    const file = await pick((signal) => Picker.pickMediaFile({ kinds: ["image"], signal }));

    return file === undefined ? [] : [file];
  },
  several: (pick) =>
    pick((signal) => Picker.pickMediaFiles({ kinds: ["image"], limit: 5, signal })),
};

function describeDate(date: PromiseSettledResult<CaptureDate | undefined>): string {
  if (date.status === "rejected") {
    return `rejected: ${date.reason instanceof FileSystemError ? date.reason.code : String(date.reason)}`;
  }

  if (date.value === undefined) {
    return "no capture date";
  }

  return date.value.offset === undefined
    ? `${date.value.local} (no offset)`
    : `${date.value.local}${date.value.offset} = ${new Date(date.value.epochMs).toISOString()}`;
}

function sameDate(left: CaptureDate | undefined, right: CaptureDate): boolean {
  return (
    left !== undefined &&
    left.local === right.local &&
    left.offset === right.offset &&
    left.epochMs === right.epochMs
  );
}

function verdictOf(
  variant: CaptureDateVariant,
  dates: Array<PromiseSettledResult<CaptureDate | undefined>>,
): CaptureDateVerdict {
  if (dates.length === 0) {
    return "none";
  }

  if (dates.some((date) => date.status === "rejected")) {
    return "failed";
  }

  if (variant === "several") {
    return "read";
  }

  const [only] = dates;

  return only?.status === "fulfilled" && sameDate(only.value, captureDateFixture.date)
    ? "match"
    : "differs";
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

    const record: CaptureDateRecord = {
      variant,
      entry: this.entries,
      result,
      dates:
        files.length === 0
          ? "none"
          : files
              .map(
                (file, index) =>
                  `${file.basename}: ${describeDate(dates[index] ?? { status: "fulfilled", value: undefined })}`,
              )
              .join(" | "),
      verdict: verdictOf(variant, dates),
    };

    this.records = [record, ...this.records];

    return record;
  }

  /** pass once the test photo matched and no pick failed or differed; fail on any differ or failure. */
  getSummary(): "pass" | "fail" | "pending" {
    if (
      this.records.some((record) => record.verdict === "differs" || record.verdict === "failed")
    ) {
      return "fail";
    }

    return this.records.some((record) => record.verdict === "match") ? "pass" : "pending";
  }

  getRecords(): Array<CaptureDateRecord> {
    return this.records;
  }

  async prepare(): Promise<Array<string>> {
    this.fixtureSave = this.saveFixture();
    await this.fixtureSave;

    return ["ap25 fixture ready: orange JPEG dated 2030-06-15 09:30 +09:30"];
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
