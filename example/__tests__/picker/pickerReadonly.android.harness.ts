import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, thrown } from "../harnessSupport";
import { BACKING, directories, directoryUri, names, sourceUri } from "./pickerHarnessSupport";

/**
 * AP-6 (Android): a provider that refuses mutation. The example's
 * `HarnessDocumentsProvider` treats every `readonly-` name as read-only: no write,
 * rename or delete, and for a directory no child creation, each with a
 * `SecurityException` the library reports as `permissionDenied`. The read-only
 * original and directory are reached through a scripted open-mode / tree pick. The
 * iOS half needs a real read-only provider (gap ambiguity 3) and is not covered.
 */
describe("AP-6: read-only provider refuses mutation (Android)", () => {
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
    await backing.createFile("readonly-locked.txt").writeText("locked\n");
    const folder = backing.createDirectory("readonly-folder");
    await folder.createFile("kept.txt").writeText("kept\n");
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("a read-only original reads, every mutation rejects permissionDenied, bytes unchanged", async () => {
    const importsBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("readonly-locked.txt")], false);
    const picked = await Picker.pickFile({ mode: "open" });

    if (picked === undefined) {
      throw new Error("expected a picked file");
    }

    expect(await picked.text()).toBe("locked\n");

    expect((await rejection(picked.writeText("more\n", { append: true }))).code).toBe(
      "permissionDenied",
    );
    expect((await rejection(picked.writeText("replaced\n"))).code).toBe("permissionDenied");
    expect((await rejection(picked.rename("free.txt"))).code).toBe("permissionDenied");
    expect((await rejection(picked.remove())).code).toBe("permissionDenied");
    expect(thrown(() => picked.open("readWrite")).code).toBe("permissionDenied");

    // Independent readback: nothing changed and the original is still there.
    const original = FileSystem.createFile(`${BACKING}readonly-locked.txt`);
    expect(await original.text()).toBe("locked\n");
    expect(await picked.text()).toBe("locked\n");
    expect(await names(published)).toEqual(importsBefore);
    expect(await names(staging)).toEqual([]);
  });

  it("a read-only directory lists and reads, child creation rejects permissionDenied", async () => {
    PickerTestHooks.scriptNextSelection([directoryUri("readonly-folder")], false);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    expect((await picked.list()).map((entry) => entry.basename)).toEqual(["kept.txt"]);

    expect(thrown(() => picked.createFile("new.txt")).code).toBe("permissionDenied");
    expect(thrown(() => picked.createDirectory("sub")).code).toBe("permissionDenied");
    expect((await rejection(picked.rename("renamed"))).code).toBe("permissionDenied");
    expect((await rejection(picked.remove())).code).toBe("permissionDenied");

    // Independent readback: no child appeared and the seeded file is intact.
    const folder = FileSystem.createDirectory(`${BACKING}readonly-folder/`);
    expect((await folder.list()).map((entry) => entry.basename)).toEqual(["kept.txt"]);
    expect(await FileSystem.createFile(`${BACKING}readonly-folder/kept.txt`).text()).toBe("kept\n");
  });
});
