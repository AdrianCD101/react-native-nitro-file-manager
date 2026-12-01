import { Platform } from "react-native";
import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import { directories, discard, names, sourceUri } from "./pickerHarnessSupport";
import { HOLD_TIMEOUT, awaitHeldAt, gateFree, stagingEmpty, tracked } from "./pickerHoldSupport";

/**
 * AP-4 (ADR-0007): the library owns empty private import folders. After a
 * caller deletes a copy, the next import removes that copy's empty
 * `<request-id>/<selection>/` folder, then the request folder once nothing is left
 * in it. Non-empty folders, caller entries, unrelated imports and the new import stay.
 * Selections are scripted (N2): Android documents of the example's
 * `HarnessDocumentsProvider`, iOS `file://` sources in the same backing directory.
 * Callers never need the folder layout; this suite reads it only through the published
 * imports directory test hook. Source ASCII only: all bytes are built from arrays.
 */
const SOURCES = [
  "unrelated.bin",
  "deleted.bin",
  "kept.bin",
  "gone.bin",
  "held.bin",
  "decoy.bin",
  "parked.bin",
  "next.bin",
  "again.bin",
];

const NOTE_BYTES = [0x4e, 0x4f, 0x54, 0x45, 0x00, 0xff, 0x0a];

const IMPOSTOR_BYTES = [0x49, 0x4d, 0x50, 0x00, 0x80, 0x0a];

/** Binary bytes distinct for every source name, including 0x00 and 0xff. */
function bytesOf(name: string): Array<number> {
  return [0x00, 0xff, 0x0a, ...Array.from(name, (character) => character.charCodeAt(0))];
}

function buffer(bytes: Array<number>): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

async function bytesAt(file: File): Promise<Array<number>> {
  return Array.from(new Uint8Array(await file.bytes()));
}

function unique(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Where one copy lives in the published imports directory. */
interface Placement {
  requestName: string;
  selectionName: string;
  /** `<published>/<request-id>/` */
  request: Directory;
  /** `<published>/<request-id>/<selection>/`, the copy's own folder. */
  selection: Directory;
}

function placementOf(copy: File): Placement {
  const root = PickerTestHooks.importPublishedDirectory;
  expect(copy.uri.startsWith(root)).toBe(true);
  const [requestName, selectionName, basename, ...rest] = copy.uri.slice(root.length).split("/");

  if (requestName === undefined || selectionName === undefined) {
    throw new Error(`expected <request>/<selection>/<name> below the imports root: ${copy.uri}`);
  }

  expect(basename).toBe(copy.basename);
  expect(rest).toEqual([]);
  const selectionUri = `${root}${requestName}/${selectionName}/`;
  expect(copy.parentUri).toBe(selectionUri);

  return {
    requestName,
    selectionName,
    request: FileSystem.createDirectory(`${root}${requestName}/`),
    selection: FileSystem.createDirectory(selectionUri),
  };
}

async function expectCopy(copy: File, name: string): Promise<void> {
  expect(copy.exists).toBe(true);
  expect(copy.basename).toBe(name);
  expect(await bytesAt(copy)).toEqual(bytesOf(name));
  expect(await bytesAt(FileSystem.createFile(copy.uri))).toEqual(bytesOf(name));
}

describe("The next import removes empty private import folders", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;
  const outputs: Array<File> = [];
  const callerEntries: Array<Directory> = [];

  beforeAll(() => {
    ({ backing, staging, published } = directories());
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();

    for (const name of SOURCES) {
      await backing.createFile(name).writeBytes(buffer(bytesOf(name)));
    }
  });

  afterEach(async () => {
    PickerTestHooks.reset();
    await gateFree();

    // discard removes each request folder derived from a result, swept or not.
    for (const output of outputs.splice(0)) {
      await discard(output);
    }

    for (const entry of callerEntries.splice(0)) {
      await entry.remove({ idempotent: true });
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  async function expectSourcesIntact(): Promise<void> {
    expect(await names(backing)).toEqual([...SOURCES].sort());

    for (const name of SOURCES) {
      expect(await bytesAt(FileSystem.createFile(`${backing.uri}${name}`))).toEqual(bytesOf(name));
    }
  }

  async function importOne(name: string): Promise<File> {
    PickerTestHooks.scriptNextSelection([sourceUri(name)], false);
    const copy = await Picker.pickFile({ mode: "copy" });

    if (copy === undefined) {
      throw new Error(`expected a copy of ${name}`);
    }

    outputs.push(copy);
    await expectCopy(copy, name);

    return copy;
  }

  async function importMany(selected: Array<string>): Promise<Array<File>> {
    PickerTestHooks.scriptNextSelection(
      selected.map((name) => sourceUri(name)),
      false,
    );
    const copies = await Picker.pickFiles({ mode: "copy" });
    outputs.push(...copies);
    expect(copies.map((copy) => copy.basename)).toEqual(selected);

    for (const copy of copies) {
      await expectCopy(copy, copy.basename);
    }

    return copies;
  }

  it("removes a deleted copy's empty folders and keeps every other folder and import", async () => {
    const unrelated = await importOne("unrelated.bin");
    const [deleted, kept] = await importMany(["deleted.bin", "kept.bin"]);
    const gone = await importOne("gone.bin");
    const held = await importOne("held.bin");

    if (deleted === undefined || kept === undefined) {
      throw new Error("expected two copies");
    }

    const keptCopy: File = kept;

    const at = {
      unrelated: placementOf(unrelated),
      deleted: placementOf(deleted),
      kept: placementOf(kept),
      gone: placementOf(gone),
      held: placementOf(held),
    };

    // One multi-selection request, one folder per selected file.
    expect(at.deleted.request.uri).toBe(at.kept.request.uri);
    expect(at.deleted.selection.uri).not.toBe(at.kept.selection.uri);
    expect((await names(at.deleted.request)).sort()).toEqual(
      [at.deleted.selectionName, at.kept.selectionName].sort(),
    );

    // A file the caller keeps beside a copy holds that folder after the copy goes.
    const note = at.held.selection.createFile("caller-note.bin");
    await note.writeBytes(buffer(NOTE_BYTES));

    await deleted.remove();
    await gone.remove();
    await held.remove();
    expect(deleted.exists).toBe(false);
    expect(gone.exists).toBe(false);
    expect(held.exists).toBe(false);

    // Deleting a copy removes no folder; the next import does.
    expect(at.deleted.selection.exists).toBe(true);
    expect(await names(at.deleted.selection)).toEqual([]);
    expect(at.gone.selection.exists).toBe(true);
    expect(await names(at.gone.selection)).toEqual([]);
    expect(await names(at.gone.request)).toEqual([at.gone.selectionName]);
    expect(await names(at.held.selection)).toEqual(["caller-note.bin"]);

    // The same layout outside the private imports root is caller data.
    const outside = FileSystem.createDirectory(
      `${FileSystem.cacheDirectory}harness-t47-outside-${unique()}/`,
    );

    outside.create();
    callerEntries.push(outside);

    const lookalike = outside
      .createDirectory(at.gone.requestName)
      .createDirectory(at.gone.selectionName);

    const next = await importOne("next.bin");
    const atNext = placementOf(next);

    // Swept: the deleted copy's empty folder, and the whole request whose only copy went.
    expect(at.deleted.selection.exists).toBe(false);
    expect(at.gone.selection.exists).toBe(false);
    expect(at.gone.request.exists).toBe(false);

    // A deleted copy's location is not reusable: whole-file writes never create parents.
    const rewrite = await rejection(gone.writeBytes(buffer(bytesOf("gone.bin"))));
    expect(rewrite.code).toBe("notFound");
    expect(at.gone.request.exists).toBe(false);

    // Kept: the sibling, the folder with the caller's file, the unrelated import,
    // the new import and the look-alike outside the root.
    const expectKept = async (): Promise<void> => {
      expect(await names(at.kept.request)).toEqual([at.kept.selectionName]);
      expect(await names(at.kept.selection)).toEqual(["kept.bin"]);
      await expectCopy(keptCopy, "kept.bin");
      expect(await names(at.held.request)).toEqual([at.held.selectionName]);
      expect(await names(at.held.selection)).toEqual(["caller-note.bin"]);
      expect(await bytesAt(FileSystem.createFile(note.uri))).toEqual(NOTE_BYTES);
      expect(await names(at.unrelated.request)).toEqual([at.unrelated.selectionName]);
      expect(await names(at.unrelated.selection)).toEqual(["unrelated.bin"]);
      await expectCopy(unrelated, "unrelated.bin");
      expect(await names(atNext.request)).toEqual([atNext.selectionName]);
      expect(await names(atNext.selection)).toEqual(["next.bin"]);
      await expectCopy(next, "next.bin");
      expect(lookalike.exists).toBe(true);
      expect(await names(lookalike)).toEqual([]);
      expect(await names(staging)).toEqual([]);
      await expectSourcesIntact();
    };

    await expectKept();

    // Idempotent: a further sweep finds nothing more to remove. The imports root
    // changes only by the new request.
    const before = await names(published);
    expect(before).not.toContain(at.gone.requestName);
    expect(before).toContain(at.deleted.requestName);
    const again = await importOne("again.bin");
    const atAgain = placementOf(again);
    expect(await names(published)).toEqual([...before, atAgain.requestName].sort());
    expect(await names(atAgain.selection)).toEqual(["again.bin"]);
    await expectKept();
  });

  it("never removes a caller entry that only looks like an import folder", async () => {
    const decoyCopy = await importOne("decoy.bin");
    const at = placementOf(decoyCopy);
    await decoyCopy.remove();

    // A file in the place of the deleted copy's folder, under the same name.
    await at.selection.remove();
    expect(at.selection.exists).toBe(false);

    const impostor = FileSystem.createFile(
      `${PickerTestHooks.importPublishedDirectory}${at.requestName}/${at.selectionName}`,
    );

    await impostor.writeBytes(buffer(IMPOSTOR_BYTES));

    // An empty caller folder inside the request, under a name the library never uses.
    const unknown = at.request.createDirectory("caller-folder");

    // An empty caller folder in the imports root whose name is not a request ID.
    const rootFolder = published.createDirectory(`harness-t47-${unique()}`);
    callerEntries.push(rootFolder);

    const next = await importOne("next.bin");

    expect(impostor.exists).toBe(true);
    expect(await bytesAt(FileSystem.createFile(impostor.uri))).toEqual(IMPOSTOR_BYTES);
    expect(unknown.exists).toBe(true);
    expect(await names(unknown)).toEqual([]);
    expect((await names(at.request)).sort()).toEqual(["caller-folder", at.selectionName].sort());
    expect(rootFolder.exists).toBe(true);
    expect(await names(rootFolder)).toEqual([]);
    expect(await names(placementOf(next).selection)).toEqual(["next.bin"]);
    expect(await names(staging)).toEqual([]);
    await expectSourcesIntact();
  });

  it("sweeps while another import is in flight and leaves that import whole", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("parked.bin")], false);
    PickerTestHooks.holdNextPick("beforeCommit", HOLD_TIMEOUT);
    const parked = tracked(Picker.pickFile({ mode: "copy" }));
    let parkedCopy: File | undefined;

    try {
      await awaitHeldAt("beforeCommit");
      // The parked request has copied into its own staging and published nothing.
      const parkedStaging = await names(staging);
      expect(parkedStaging.length).toBe(1);

      const deleted = await importOne("deleted.bin");
      const at = placementOf(deleted);
      await deleted.remove();
      expect(at.selection.exists).toBe(true);

      // This import's sweep runs while the parked request is still active.
      const next = await importOne("next.bin");
      expect(at.selection.exists).toBe(false);
      expect(at.request.exists).toBe(false);
      expect(await names(staging)).toEqual(parkedStaging);
      expect(await names(placementOf(next).selection)).toEqual(["next.bin"]);
    } finally {
      PickerTestHooks.releasePickHold();
      const result = await parked.settled;

      if (result.outcome === "fulfilled" && result.value !== undefined) {
        parkedCopy = result.value;
        outputs.push(parkedCopy);
      }
    }

    if (parkedCopy === undefined) {
      throw new Error("expected the parked import to resolve");
    }

    expect(parked.settlements).toBe(1);
    await expectCopy(parkedCopy, "parked.bin");
    const atParked = placementOf(parkedCopy);
    expect(await names(atParked.request)).toEqual([atParked.selectionName]);
    expect(await names(atParked.selection)).toEqual(["parked.bin"]);
    await stagingEmpty(staging);
    await expectSourcesIntact();
  });
});

describe("Picker retained imports", () => {
  it("sweeps abandoned staging on a later import without evicting published copies", async () => {
    const source = FileSystem.createDirectory(
      `${FileSystem.cacheDirectory}harness-saf/ap10-harness/`,
    );

    const abandoned = FileSystem.createDirectory(
      `${PickerTestHooks.importStagingDirectory}c6e30c01-035d-4c49-9984-9764885a0130/`,
    );

    const copies: Array<File> = [];
    const text = "First report fixture\n";
    const hash = "a467d8290f1c161a9631d3e9da81b2754a1928005f22be603d71027952df7867";
    PickerTestHooks.reset();

    try {
      if (!source.exists) {
        source.create({ intermediates: true });
      }

      await source.createFile("ap10-report.txt").writeText(text);

      const uri =
        Platform.OS === "android"
          ? `content://com.nitrofilemanagerexample.documents/tree/root/document/${encodeURIComponent("root/ap10-harness/ap10-report.txt")}`
          : `${source.uri}ap10-report.txt`;

      for (let index = 0; index < 2; index += 1) {
        if (index === 1) {
          abandoned.create({ intermediates: true });
          await abandoned.createFile("partial.txt").writeText("abandoned AP-10 bytes");
          expect(abandoned.exists).toBe(true);
        }

        PickerTestHooks.scriptNextSelection([uri], false);
        const copy = await Picker.pickFile({ mode: "copy" });

        if (copy === undefined) {
          throw new Error("Expected an imported copy");
        }

        copies.push(copy);
        expect(copy.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
        expect(abandoned.exists).toBe(false);

        for (const retained of copies) {
          expect(retained.size).toBe(21);
          expect(await retained.text()).toBe(text);
          expect(await retained.hash("sha256")).toBe(hash);
        }
      }

      expect(new Set(copies.map((copy) => copy.uri)).size).toBe(2);
      expect(await FileSystem.createFile(`${source.uri}ap10-report.txt`).text()).toBe(text);
    } finally {
      PickerTestHooks.reset();

      for (const copy of copies) {
        const root = PickerTestHooks.importPublishedDirectory;
        const request = copy.uri.slice(root.length).split("/")[0];

        if (copy.uri.startsWith(root) && request) {
          await FileSystem.createDirectory(`${root}${request}/`).remove({ idempotent: true });
        }
      }

      await abandoned.remove({ idempotent: true });
      await source.remove({ idempotent: true });
    }
  });
});
