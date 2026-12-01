import { describe, it, expect, beforeEach, afterEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { code } from "../harnessSupport";
import { BACKING, IS_ANDROID, directoryUri, names } from "./pickerHarnessSupport";
import { HOLD_TIMEOUT, tracked } from "./pickerHoldSupport";

/**
 * L2 controlled holds for a scoped directory list and a scoped relocation.
 *
 * A scripted persistable pick reaches the example's own `HarnessDocumentsProvider` on
 * Android, so the held work captures real provider access and the grant can be inspected.
 * iOS scripts sandbox `file://` URLs through the same lease code as a real pick: the pick
 * starts one balanced security scope, which the hold reports as retained access although
 * the sandbox does not need it. Real external iOS scope is qualified by the external-provider
 * flows. Entries created through `FileSystem` hold no lease on either platform
 * and are the controls.
 *
 * A parked hold occupies one of the four filesystem I/O slots, so while one is parked a
 * test calls only synchronous entry members and picker registry methods. Sources stay
 * ASCII only.
 */

/** A listed child of a scoped directory: a descendant that shares its access. */
async function listedFile(directory: Directory, name: string): Promise<File> {
  const entry = (await directory.list()).find((candidate) => candidate.basename === name);

  if (entry === undefined || entry.isDirectory) {
    throw new Error(`expected a listed file ${name}`);
  }

  return entry;
}

async function listedDirectory(directory: Directory, name: string): Promise<Directory> {
  const entry = (await directory.list()).find((candidate) => candidate.basename === name);

  if (entry === undefined || !entry.isDirectory) {
    throw new Error(`expected a listed directory ${name}`);
  }

  return entry;
}

/**
 * The pick's one grant (an Android persistable grant, an iOS security-scope start) is
 * still held: live holders remain. Android also reads the system's persisted grant.
 */
function expectGrantHeld(uri: string): void {
  expect(PickerTestHooks.grantsAcquired).toBe(1);
  expect(PickerTestHooks.grantsReleased).toBe(0);

  if (IS_ANDROID) {
    expect(PickerTestHooks.hasPersistedGrant(uri)).toBe(true);
  }
}

/** A sandbox directory under the backing folder, outside any picked scope. */
function sandbox(name: string): Directory {
  const directory = FileSystem.createDirectory(`${BACKING}${name}/`);
  directory.create();

  return directory;
}

describe("Picker scoped list and relocation holds", () => {
  let backing: Directory;
  const tokens: Array<string> = [];
  const pickedUris: Array<string> = [];

  async function pickDirectory(relativePath: string): Promise<Directory> {
    const uri = directoryUri(relativePath);
    PickerTestHooks.scriptNextSelection([uri], IS_ANDROID);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    pickedUris.push(uri);

    return picked;
  }

  async function persist(entry: Directory): Promise<string> {
    const token = await Picker.persist(entry);
    tokens.push(token);

    return token;
  }

  beforeEach(async () => {
    // A grant left by an interrupted run would hide this run's acquisition.
    if (IS_ANDROID) {
      for (const name of ["l2-list", "l2-move", "l2-copy"]) {
        PickerTestHooks.revokeGrant(directoryUri(name));
      }
    }

    PickerTestHooks.reset();
    backing = FileSystem.createDirectory(BACKING);
    await backing.remove({ idempotent: true });
    backing.create();
  });

  afterEach(async () => {
    PickerTestHooks.reset();

    for (const token of tokens.splice(0)) {
      await Picker.forget(token);
    }

    for (const uri of pickedUris.splice(0)) {
      if (IS_ANDROID) {
        PickerTestHooks.revokeGrant(uri);
      }
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await FileSystem.createDirectory(BACKING).remove({ idempotent: true });
  });

  describe("list hold", () => {
    it("L2: forget completes while a scoped list is held; the list settles once and its descendants keep access", async () => {
      const fixture = sandbox("l2-list");
      await fixture.createFile("alpha.txt").writeText("alpha\n");
      await fixture.createDirectory("nested").createFile("inner.txt").writeText("inner\n");
      const picked = await pickDirectory("l2-list");
      const token = await persist(picked);
      expectGrantHeld(picked.uri);

      PickerTestHooks.holdNextDirectoryList(picked.uri, HOLD_TIMEOUT);
      const listing = tracked(picked.list());

      try {
        expect(await PickerTestHooks.awaitDirectoryListHold(5000)).toBe(true);
        expect(PickerTestHooks.directoryListHoldState).toBe("held");
        expect(listing.settlements).toBe(0);
        expect(picked.exists).toBe(true);

        await Picker.forget(token);
        expect(await code(Picker.restore(token))).toBe("notFound");
        expect(await PickerTestHooks.listRegistrations()).not.toContain(token);
        expect(PickerTestHooks.directoryListHoldState).toBe("held");
        expect(listing.settlements).toBe(0);
        // The held list and the picked Directory are live holders: no release yet.
        expectGrantHeld(picked.uri);
      } finally {
        PickerTestHooks.releaseDirectoryListHold();
      }

      const settled = await listing.settled;
      expect(listing.settlements).toBe(1);
      expect(PickerTestHooks.directoryListHoldState).toBe("released");

      if (settled.outcome !== "fulfilled") {
        throw settled.error;
      }

      const entries = settled.value;
      expect(entries.map((entry) => entry.basename).sort()).toEqual(["alpha.txt", "nested"]);

      // Every returned descendant still reads and writes after the registration is gone.
      const alpha = entries.find((entry) => entry.basename === "alpha.txt");
      const nested = entries.find((entry) => entry.basename === "nested");

      if (alpha === undefined || alpha.isDirectory) {
        throw new Error("expected alpha.txt");
      }

      if (nested === undefined || !nested.isDirectory) {
        throw new Error("expected nested");
      }

      expect(await alpha.text()).toBe("alpha\n");
      await alpha.writeText("more\n", { append: true });
      expect(await alpha.text()).toBe("alpha\nmore\n");
      expect(await names(nested)).toEqual(["inner.txt"]);
      expect(await (await listedFile(nested, "inner.txt")).text()).toBe("inner\n");
      const created = nested.createFile("after-forget.txt");
      await created.writeText("after\n");
      expect(await created.text()).toBe("after\n");
      expect(await names(nested)).toEqual(["after-forget.txt", "inner.txt"]);

      // The hold is one-shot, and the original holder still lists.
      expect(await names(picked)).toEqual(["alpha.txt", "nested"]);
      expect(PickerTestHooks.directoryListHoldState).toBe("released");
      expectGrantHeld(picked.uri);
    });

    it("targets only the armed directory; listInfo and relocation pass; reset releases a held list", async () => {
      const held = sandbox("list-held");
      await held.createFile("kept.txt").writeText("kept\n");
      const other = sandbox("list-other");
      await other.createFile("other.txt").writeText("other\n");

      PickerTestHooks.holdNextDirectoryList(held.uri, HOLD_TIMEOUT);
      expect(await names(other)).toEqual(["other.txt"]);
      expect((await held.listInfo()).map((info) => info.uri.endsWith("kept.txt"))).toEqual([true]);
      await (await listedFile(other, "other.txt")).copy(held);
      expect(PickerTestHooks.directoryListHoldState).toBe("armed");
      expect(PickerTestHooks.relocationHoldState).toBe("idle");

      const listing = tracked(held.list());
      // A directory created through FileSystem holds no lease: the control.
      expect(await PickerTestHooks.awaitDirectoryListHold(5000)).toBe(false);
      PickerTestHooks.reset();
      const settled = await listing.settled;

      if (settled.outcome !== "fulfilled") {
        throw settled.error;
      }

      expect(settled.value.map((entry) => entry.basename).sort()).toEqual([
        "kept.txt",
        "other.txt",
      ]);
      expect(listing.settlements).toBe(1);
      expect(PickerTestHooks.directoryListHoldState).toBe("idle");
    });

    it("an unreleased list hold fails with ioError rather than passing on timeout", async () => {
      const directory = sandbox("list-timeout");
      await directory.createFile("entry.txt").writeText("entry\n");
      PickerTestHooks.holdNextDirectoryList(directory.uri, 200);
      const listing = code(directory.list());
      await PickerTestHooks.awaitDirectoryListHold(5000);
      expect(await listing).toBe("ioError");
      expect(PickerTestHooks.directoryListHoldState).toBe("timed-out");
      // The next list is not parked.
      expect(await names(directory)).toEqual(["entry.txt"]);
    });
  });

  describe("relocation hold", () => {
    it("L2: forget completes while a scoped move is held; the move settles once and its results stay usable", async () => {
      const fixture = sandbox("l2-move");
      await fixture.createFile("moved.txt").writeText("moved bytes\n");
      fixture.createDirectory("target");
      const picked = await pickDirectory("l2-move");
      const token = await persist(picked);
      const source = await listedFile(picked, "moved.txt");
      const target = await listedDirectory(picked, "target");
      const sourceUri = source.uri;
      expectGrantHeld(picked.uri);

      PickerTestHooks.holdNextRelocation(sourceUri, HOLD_TIMEOUT);
      const move = tracked(source.move(target));

      try {
        expect(await PickerTestHooks.awaitRelocationHold(5000)).toEqual({
          sourceAccess: true,
          destinationAccess: true,
        });
        expect(PickerTestHooks.relocationHoldState).toBe("held");
        expect(move.settlements).toBe(0);
        // Nothing has moved yet.
        expect(source.uri).toBe(sourceUri);
        expect(source.exists).toBe(true);

        await Picker.forget(token);
        expect(await code(Picker.restore(token))).toBe("notFound");
        expect(await PickerTestHooks.listRegistrations()).not.toContain(token);
        expect(PickerTestHooks.relocationHoldState).toBe("held");
        expect(move.settlements).toBe(0);
        expectGrantHeld(picked.uri);
      } finally {
        PickerTestHooks.releaseRelocationHold();
      }

      expect(await move.settled).toEqual({ outcome: "fulfilled", value: undefined });
      expect(move.settlements).toBe(1);
      expect(PickerTestHooks.relocationHoldState).toBe("released");

      // The moved File follows its new location and still reads and writes.
      expect(source.uri).not.toBe(sourceUri);
      expect(source.basename).toBe("moved.txt");
      expect(await source.text()).toBe("moved bytes\n");
      await source.writeText("appended\n", { append: true });
      expect(await source.text()).toBe("moved bytes\nappended\n");
      // The destination holder and the original holder see the result.
      expect(await names(target)).toEqual(["moved.txt"]);
      expect(await (await listedFile(target, "moved.txt")).text()).toBe("moved bytes\nappended\n");
      expect(await names(picked)).toEqual(["target"]);
      expect(await code(FileSystem.createFile(`${BACKING}l2-move/moved.txt`).text())).toBe(
        "notFound",
      );
      expectGrantHeld(picked.uri);
    });

    it("L2: forget completes while a scoped copy out of the scope is held; source and copy stay usable", async () => {
      const fixture = sandbox("l2-copy");
      await fixture.createFile("copied.txt").writeText("copied bytes\n");
      const destination = sandbox("l2-copy-out");
      const picked = await pickDirectory("l2-copy");
      const token = await persist(picked);
      const source = await listedFile(picked, "copied.txt");

      PickerTestHooks.holdNextRelocation(source.uri, HOLD_TIMEOUT);
      const copy = tracked(source.copy(destination));

      try {
        // Source and destination access are reported separately.
        expect(await PickerTestHooks.awaitRelocationHold(5000)).toEqual({
          sourceAccess: true,
          destinationAccess: false,
        });
        expect(copy.settlements).toBe(0);
        expect(destination.exists).toBe(true);

        await Picker.forget(token);
        expect(await code(Picker.restore(token))).toBe("notFound");
        expect(PickerTestHooks.relocationHoldState).toBe("held");
        expect(copy.settlements).toBe(0);
        expectGrantHeld(picked.uri);
      } finally {
        PickerTestHooks.releaseRelocationHold();
      }

      expect(await copy.settled).toEqual({ outcome: "fulfilled", value: undefined });
      expect(copy.settlements).toBe(1);
      expect(PickerTestHooks.relocationHoldState).toBe("released");
      expect(await names(destination)).toEqual(["copied.txt"]);
      expect(await (await listedFile(destination, "copied.txt")).text()).toBe("copied bytes\n");
      // The scoped source is untouched and still writable after forget.
      expect(await source.text()).toBe("copied bytes\n");
      await source.writeText("source only\n", { append: true });
      expect(await source.text()).toBe("copied bytes\nsource only\n");
      expect(await (await listedFile(destination, "copied.txt")).text()).toBe("copied bytes\n");
      expectGrantHeld(picked.uri);
    });

    it("every relocation entry point parks at the hold before any I/O", async () => {
      const root = sandbox("relocations");
      const file = root.createFile("file.txt");
      await file.writeText("file\n");
      const folder = root.createDirectory("folder");
      await folder.createFile("inside.txt").writeText("inside\n");
      const into = root.createDirectory("into");

      const cases: Array<[string, () => Promise<void>]> = [
        ["File.copy", () => file.copy(FileSystem.createFile(`${root.uri}file-copy.txt`))],
        ["File.rename", () => file.rename("file-renamed.txt")],
        ["File.move", () => file.move(FileSystem.createFile(`${root.uri}file-moved.txt`))],
        ["Directory.copy", () => folder.copy(into)],
        ["Directory.rename", () => folder.rename("folder-renamed")],
        [
          "Directory.move",
          () => folder.move(FileSystem.createDirectory(`${root.uri}folder-moved/`)),
        ],
      ];

      for (const [label, start] of cases) {
        const entry = label.startsWith("File") ? file : folder;
        PickerTestHooks.holdNextRelocation(entry.uri, HOLD_TIMEOUT);
        const relocation = tracked(start());

        try {
          expect(await PickerTestHooks.awaitRelocationHold(5000)).toEqual({
            sourceAccess: false,
            destinationAccess: false,
          });
          expect(relocation.settlements).toBe(0);
        } finally {
          PickerTestHooks.releaseRelocationHold();
        }

        expect([label, await relocation.settled]).toEqual([
          label,
          { outcome: "fulfilled", value: undefined },
        ]);
        expect(relocation.settlements).toBe(1);
        expect(PickerTestHooks.relocationHoldState).toBe("released");
      }

      expect(await names(root)).toEqual([
        "file-copy.txt",
        "file-moved.txt",
        "folder-moved",
        "into",
      ]);
      expect(await names(into)).toEqual(["folder"]);
      expect(await file.text()).toBe("file\n");
      expect(await names(folder)).toEqual(["inside.txt"]);
    });

    it("targets only the armed source; reads and relocations onto it pass; reset releases a held relocation", async () => {
      const root = sandbox("relocation-target");
      const held = root.createFile("held.txt");
      await held.writeText("held\n");
      const other = root.createFile("other.txt");
      await other.writeText("other\n");

      PickerTestHooks.holdNextRelocation(held.uri, HOLD_TIMEOUT);
      await other.rename("other-renamed.txt");
      // The armed URI as a destination is not a source: this copy is not parked.
      await other.copy(FileSystem.createFile(held.uri), { overwrite: true });
      expect(await held.text()).toBe("other\n");
      expect(await names(root)).toEqual(["held.txt", "other-renamed.txt"]);
      expect(PickerTestHooks.relocationHoldState).toBe("armed");
      expect(PickerTestHooks.directoryListHoldState).toBe("idle");
      expect(PickerTestHooks.snapshotReadHoldState).toBe("idle");

      const rename = tracked(held.rename("held-renamed.txt"));
      // Entries created through FileSystem hold no lease: the control.
      expect(await PickerTestHooks.awaitRelocationHold(5000)).toEqual({
        sourceAccess: false,
        destinationAccess: false,
      });
      expect(held.basename).toBe("held.txt");
      PickerTestHooks.reset();
      expect(await rename.settled).toEqual({ outcome: "fulfilled", value: undefined });
      expect(rename.settlements).toBe(1);
      expect(PickerTestHooks.relocationHoldState).toBe("idle");
      expect(held.basename).toBe("held-renamed.txt");
      expect(await held.text()).toBe("other\n");
      expect(await names(root)).toEqual(["held-renamed.txt", "other-renamed.txt"]);
    });

    it("an unreleased relocation hold fails with ioError before any I/O", async () => {
      const root = sandbox("relocation-timeout");
      const source = root.createFile("source.txt");
      await source.writeText("source\n");
      const sourceUri = source.uri;
      const destination = root.createDirectory("destination");

      PickerTestHooks.holdNextRelocation(sourceUri, 200);
      const move = code(source.move(destination));
      await PickerTestHooks.awaitRelocationHold(5000);
      expect(await move).toBe("ioError");
      expect(PickerTestHooks.relocationHoldState).toBe("timed-out");
      // The failed move left the source in place and the destination empty.
      expect(source.uri).toBe(sourceUri);
      expect(await source.text()).toBe("source\n");
      expect(await names(destination)).toEqual([]);
      // The next relocation is not parked.
      await source.move(destination);
      expect(await names(destination)).toEqual(["source.txt"]);
    });
  });
});
