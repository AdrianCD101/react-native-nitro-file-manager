import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { BACKING, directories, directoryUri, names, sourceUri } from "./pickerHarnessSupport";

/**
 * AP-5 (open mode edits the original, single and multi) and AP-7 (directory round
 * trip in place) through a scripted selection. Readback is independent: it reads the
 * backing file or directory through a fresh `file://` object, never through the
 * picked object. Android scripts documents and trees of the example's own
 * `HarnessDocumentsProvider`; iOS scripts `file://` URLs of the same directory. Both
 * are sandbox sources, not another app's storage, so the external half stays with
 * the Argent e2e tests. Source ASCII only.
 */
function backingFile(relativePath: string): File {
  return FileSystem.createFile(`${BACKING}${relativePath}`);
}

function backingDirectory(relativePath: string): Directory {
  return FileSystem.createDirectory(`${BACKING}${relativePath}/`);
}

async function expectedNames(directory: Directory): Promise<Array<string>> {
  return names(directory);
}

describe("AP-5: open mode edits the original", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;

  beforeAll(() => {
    ({ backing, staging, published } = directories());
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    const folder = backing.createDirectory("ap5");

    for (const name of ["first.txt", "second.txt", "third.txt"]) {
      await folder.createFile(name).writeText(`original ${name}\n`);
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("single open: the result is the original, an appended marker shows on independent readback", async () => {
    const importsBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("ap5/first.txt")], false);
    const picked = await Picker.pickFile({ mode: "open" });

    if (picked === undefined) {
      throw new Error("expected a picked file");
    }

    expect(picked.isDirectory).toBe(false);
    expect(picked.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(false);
    expect(picked.uri.startsWith(PickerTestHooks.importStagingDirectory)).toBe(false);
    expect(picked.basename).toBe("first.txt");
    expect(await picked.text()).toBe("original first.txt\n");

    await picked.writeText("MARKER-A\n", { append: true });
    expect(await picked.text()).toBe("original first.txt\nMARKER-A\n");
    expect(await backingFile("ap5/first.txt").text()).toBe("original first.txt\nMARKER-A\n");

    // Replacing the whole file also reaches the original.
    await picked.writeText("replaced\n");
    expect(await backingFile("ap5/first.txt").text()).toBe("replaced\n");

    // A change made outside the picked object is visible through it.
    await backingFile("ap5/first.txt").writeText("changed outside\n");
    expect(await picked.text()).toBe("changed outside\n");

    // Open mode imports nothing.
    expect(await names(published)).toEqual(importsBefore);
    expect(await names(staging)).toEqual([]);
    // Siblings are untouched.
    expect(await backingFile("ap5/second.txt").text()).toBe("original second.txt\n");
  });

  it("multi open: every original carries its own marker, in selection order, with no import", async () => {
    const importsBefore = await names(published);
    const order = ["third.txt", "first.txt", "second.txt"];
    PickerTestHooks.scriptNextSelection(
      order.map((name) => sourceUri(`ap5/${name}`)),
      false,
    );
    const picked = await Picker.pickFiles({ mode: "open" });

    if (picked === undefined) {
      throw new Error("expected picked files");
    }

    expect(picked.map((file) => file.basename)).toEqual(order);

    for (const file of picked) {
      expect(file.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(false);
      await file.writeText(`MARKER-${file.basename}\n`, { append: true });
    }

    for (const name of order) {
      expect(await backingFile(`ap5/${name}`).text()).toBe(`original ${name}\nMARKER-${name}\n`);
    }

    expect(await names(published)).toEqual(importsBefore);
    expect(await names(staging)).toEqual([]);
  });

  it("a second open of the same original sees the first pick's write", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("ap5/second.txt")], false);
    const first = await Picker.pickFile({ mode: "open" });
    PickerTestHooks.scriptNextSelection([sourceUri("ap5/second.txt")], false);
    const second = await Picker.pickFile({ mode: "open" });

    if (first === undefined || second === undefined) {
      throw new Error("expected picked files");
    }

    await first.writeText("from first\n", { append: true });
    expect(await second.text()).toBe("original second.txt\nfrom first\n");
    expect(await backingFile("ap5/second.txt").text()).toBe("original second.txt\nfrom first\n");
  });
});

describe("AP-7: directory round trip in place", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;

  beforeAll(() => {
    ({ backing, staging, published } = directories());
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    const folder = backing.createDirectory("ap7");
    await folder.createFile("seed.txt").writeText("seed\n");
    await folder.createDirectory("nested").createFile("inner.txt").writeText("inner\n");
    backing.createDirectory("ap7-other").createFile("elsewhere.txt");
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("lists, creates, reads and removes an owned child; every effect shows in the source folder", async () => {
    const importsBefore = await names(published);
    PickerTestHooks.scriptNextSelection([directoryUri("ap7")], false);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    expect(picked.isDirectory).toBe(true);
    expect(picked.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(false);
    expect((await picked.list()).map((entry) => entry.basename).sort()).toEqual([
      "nested",
      "seed.txt",
    ]);

    const owned = picked.createFile("owned.txt");
    await owned.writeText("owned by the app\n");
    expect(await owned.text()).toBe("owned by the app\n");
    expect(await backingFile("ap7/owned.txt").text()).toBe("owned by the app\n");

    const made = picked.createDirectory("made");
    expect(backingDirectory("ap7/made").exists).toBe(true);
    await made.createFile("deep.txt").writeText("deep\n");
    expect(await backingFile("ap7/made/deep.txt").text()).toBe("deep\n");
    expect(await expectedNames(backingDirectory("ap7"))).toEqual([
      "made",
      "nested",
      "owned.txt",
      "seed.txt",
    ]);
    expect((await picked.list()).map((entry) => entry.basename).sort()).toEqual([
      "made",
      "nested",
      "owned.txt",
      "seed.txt",
    ]);

    await owned.remove();
    await made.remove();
    expect(backingFile("ap7/owned.txt").exists).toBe(false);
    expect(backingDirectory("ap7/made").exists).toBe(false);
    expect(await expectedNames(backingDirectory("ap7"))).toEqual(["nested", "seed.txt"]);
    // The seeded content is untouched.
    expect(await backingFile("ap7/seed.txt").text()).toBe("seed\n");
    expect(await backingFile("ap7/nested/inner.txt").text()).toBe("inner\n");
    expect(await names(published)).toEqual(importsBefore);
    expect(await names(staging)).toEqual([]);
  });

  it("a file written outside the picked directory shows in its listing", async () => {
    PickerTestHooks.scriptNextSelection([directoryUri("ap7")], false);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    await backingFile("ap7/outside.txt").writeText("outside\n");
    const listed = (await picked.list()).find((entry) => entry.basename === "outside.txt");

    if (listed === undefined || listed.isDirectory) {
      throw new Error("expected a listed File");
    }

    expect(await listed.text()).toBe("outside\n");
  });

  it("initialDirectory is accepted as a hint: the pick may land outside the hinted folder", async () => {
    PickerTestHooks.scriptNextSelection([directoryUri("ap7")], false);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    PickerTestHooks.reset();
    PickerTestHooks.scriptNextSelection([directoryUri("ap7-other")], false);
    const again = await Picker.pickDirectory({ initialDirectory: picked });

    if (again === undefined) {
      throw new Error("expected a picked directory");
    }

    expect(again.uri).not.toBe(picked.uri);
    expect(again.basename).toBe("ap7-other");
    expect(await expectedNames(again)).toEqual(["elsewhere.txt"]);
    // The hint does not confine the file variants either.
    PickerTestHooks.scriptNextSelection([sourceUri("ap7/seed.txt")], false);
    const file = await Picker.pickFile({ mode: "open", initialDirectory: again });

    if (file === undefined) {
      throw new Error("expected a picked file");
    }

    expect(await file.text()).toBe("seed\n");
  });
});
