import { FileSystem, FileSystemError, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import type { PickStarter } from "../usePickerRunner";

/**
 * AP-23 driver: copy a folder picked in place (ADR 0023). On iOS a picked folder's parent
 * lies outside its grant, so the relocation hazard check cannot open that parent and resolves
 * the folder through the folder itself. Only a physical iPhone enforces that; the Simulator
 * does not.
 *
 * The user picks an empty folder outside the app, such as one made in Files under On My iPhone or
 * iCloud Drive. The driver writes its fixture into it through the grant, copies the picked folder
 * into the owned `ap23/` cache folder, checks the copy against the fixture constants, checks that
 * copying the folder into itself still rejects `invalidArgument`, then removes what it wrote.
 * The owned cache folder is prepared on mount and removed on unmount, with anything still
 * written into the picked folder.
 */
export const AP23_FIXTURE = {
  file: "ap23-a.txt",
  text: "alpha",
  folder: "ap23-nested",
  nestedFile: "ap23-b.txt",
  nestedText: "beta",
} as const;

export type InPlaceCopyRecord = {
  entry: number;
  /** `copied`, `dismissed` or `not empty`. */
  result: string;
  /** The picked folder's name, or `none`. */
  folder: string;
  /** `fulfilled`, or the error code of copying the picked folder into the app. */
  copy: string;
  /** The copy holds exactly the fixture's file and folder, with the fixture's texts. */
  copyMatches: boolean;
  /** The error code of copying the picked folder into itself; `invalidArgument` is expected. */
  selfCopy: string;
  /** What the driver wrote into the picked folder is gone again. */
  fixtureRemoved: boolean;
  verdict: "PASS" | "FAIL";
};

async function outcome(work: Promise<unknown>): Promise<string> {
  try {
    await work;

    return "fulfilled";
  } catch (error) {
    return error instanceof FileSystemError ? error.code : String(error);
  }
}

async function names(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

class InPlaceCopyChecks {
  private readonly root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}ap23/`);
  private records: Array<InPlaceCopyRecord> = [];
  private written: Array<File | Directory> = [];

  async prepare(): Promise<Array<string>> {
    await this.root.remove({ idempotent: true });
    this.root.create();

    return [`copies go to ${this.root.uri}`, "ready"];
  }

  async cleanup(): Promise<Array<string>> {
    await this.removeWritten();
    await this.root.remove({ idempotent: true });

    return ["removed"];
  }

  getRecords(): Array<InPlaceCopyRecord> {
    return [...this.records];
  }

  async run(pick: PickStarter): Promise<InPlaceCopyRecord> {
    const entry = this.records.length + 1;
    const skipped = { copy: "none", copyMatches: false, selfCopy: "none", fixtureRemoved: true };
    const folder = await pick((signal) => Picker.pickDirectory({ signal }));

    if (folder === undefined) {
      return this.keep({ entry, result: "dismissed", folder: "none", ...skipped, verdict: "FAIL" });
    }

    // An empty folder keeps the check exact and leaves nothing of the user's at risk.
    if ((await folder.list()).length > 0) {
      return this.keep({
        entry,
        result: "not empty",
        folder: folder.basename,
        ...skipped,
        verdict: "FAIL",
      });
    }

    await this.writeFixture(folder);
    const copy = FileSystem.createDirectory(`${this.root.uri}copy-${entry}/`);
    const copied = await outcome(folder.copy(copy));
    const copyMatches = copied === "fulfilled" && (await this.matchesFixture(copy));
    const selfCopy = await outcome(folder.copy(folder));
    await this.removeWritten();
    const fixtureRemoved = (await folder.list()).length === 0;
    const passed = copyMatches && selfCopy === "invalidArgument" && fixtureRemoved;

    return this.keep({
      entry,
      result: "copied",
      folder: folder.basename,
      copy: copied,
      copyMatches,
      selfCopy,
      fixtureRemoved,
      verdict: passed ? "PASS" : "FAIL",
    });
  }

  private keep(record: InPlaceCopyRecord): InPlaceCopyRecord {
    this.records = [record, ...this.records];

    return record;
  }

  private async writeFixture(folder: Directory): Promise<void> {
    const file = folder.createFile(AP23_FIXTURE.file);
    await file.writeText(AP23_FIXTURE.text);
    const nested = folder.createDirectory(AP23_FIXTURE.folder);
    await nested.createFile(AP23_FIXTURE.nestedFile).writeText(AP23_FIXTURE.nestedText);
    this.written = [file, nested];
  }

  private async matchesFixture(copy: Directory): Promise<boolean> {
    const nested = FileSystem.createDirectory(`${copy.uri}${AP23_FIXTURE.folder}/`);
    const file = FileSystem.createFile(`${copy.uri}${AP23_FIXTURE.file}`);
    const nestedFile = FileSystem.createFile(`${nested.uri}${AP23_FIXTURE.nestedFile}`);

    return (
      JSON.stringify(await names(copy)) ===
        JSON.stringify([AP23_FIXTURE.file, AP23_FIXTURE.folder].sort()) &&
      JSON.stringify(await names(nested)) === JSON.stringify([AP23_FIXTURE.nestedFile]) &&
      (await file.text()) === AP23_FIXTURE.text &&
      (await nestedFile.text()) === AP23_FIXTURE.nestedText
    );
  }

  private async removeWritten(): Promise<void> {
    const written = this.written;
    this.written = [];

    for (const entry of written) {
      await entry.remove({ idempotent: true });
    }
  }
}

export const inPlaceCopyChecks = new InPlaceCopyChecks();
