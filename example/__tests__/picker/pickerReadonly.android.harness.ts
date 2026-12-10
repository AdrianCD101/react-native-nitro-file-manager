import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, thrown } from "../harnessSupport";
import { BACKING, directories, directoryUri, names, sourceUri } from "./pickerHarnessSupport";

// The provider refuses `readonly-` mutation with SecurityException; iOS needs a real provider.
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
    expect(thrown(() => picked.open("readwrite")).code).toBe("permissionDenied");

    const original = FileSystem.file(`${BACKING}readonly-locked.txt`);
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

    const folder = FileSystem.directory(`${BACKING}readonly-folder/`);
    expect((await folder.list()).map((entry) => entry.basename)).toEqual(["kept.txt"]);
    expect(await FileSystem.file(`${BACKING}readonly-folder/kept.txt`).text()).toBe("kept\n");
  });
});
