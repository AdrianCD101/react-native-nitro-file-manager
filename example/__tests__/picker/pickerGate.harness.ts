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
import type { Directory, File, FileSystemError } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import { BACKING, directories, discard, names, sourceUri } from "./pickerHarnessSupport";

// Gate logic only: `reservePresentation` takes the real shared gate with no OS UI.
describe("AP-16: competing pick against a held presentation gate", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;
  let source: File;
  let held = false;

  beforeAll(() => {
    ({ backing, staging, published } = directories());
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    source = backing.createFile("gate.txt");
    await source.writeText("gate source\n");
  });

  afterEach(async () => {
    if (held) {
      await PickerTestHooks.releasePresentation();
    }

    held = false;
    PickerTestHooks.reset();
  });

  afterAll(async () => {
    await backing.remove({ idempotent: true });
  });

  async function reserve() {
    await PickerTestHooks.reservePresentation();
    held = true;
  }

  async function release() {
    await PickerTestHooks.releasePresentation();
    held = false;
  }

  it("every pick variant and export rejects busy, presents nothing, and leaves the gate held", async () => {
    const importsBefore = await names(published);
    await reserve();
    expect(await PickerTestHooks.hasPresentation()).toBe(true);

    const competitors: Array<[string, () => Promise<FileSystemError>]> = [
      ["pickFile", () => rejection(Picker.pickFile())],
      ["pickFile open", () => rejection(Picker.pickFile({ mode: "open" }))],
      ["pickFiles", () => rejection(Picker.pickFiles())],
      ["pickDirectory", () => rejection(Picker.pickDirectory())],
      ["exportFile", () => rejection(Picker.exportFile(source))],
    ];

    for (const [label, competitor] of competitors) {
      const error = await competitor();
      expect(`${label}: ${error.code}`).toBe(`${label}: busy`);
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      expect(PickerTestHooks.presentationsStarted).toBe(0);
    }

    expect(await names(staging)).toEqual([]);
    expect(await names(published)).toEqual(importsBefore);
    expect(await source.text()).toBe("gate source\n");
  });

  it("seam property: a scripted selection stands in for the chooser and does not consult the gate", async () => {
    // The scripted branch runs before the gate, so a scripted pick is never gate evidence.
    await reserve();
    PickerTestHooks.scriptNextSelection([sourceUri("gate.txt")], false);
    const picked = await Picker.pickFile();

    if (picked === undefined) {
      throw new Error("expected an imported file");
    }

    try {
      expect(await picked.text()).toBe("gate source\n");
      expect(PickerTestHooks.presentationsStarted).toBe(1);
      // The reservation is not the pick's to release.
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
    } finally {
      await discard(picked);
    }

    expect((await rejection(Picker.pickFile())).code).toBe("busy");
  });

  it("after the first chooser goes away a fresh pick works, then the gate is free again", async () => {
    await reserve();
    expect((await rejection(Picker.pickFile())).code).toBe("busy");
    await release();
    expect(await PickerTestHooks.hasPresentation()).toBe(false);

    PickerTestHooks.reset();
    PickerTestHooks.scriptNextSelection([sourceUri("gate.txt")], false);
    const picked = await Picker.pickFile();

    if (picked === undefined) {
      throw new Error("expected an imported file");
    }

    try {
      expect(await picked.text()).toBe("gate source\n");
      expect(PickerTestHooks.presentationsStarted).toBe(1);
      expect(await PickerTestHooks.hasPresentation()).toBe(false);
    } finally {
      await discard(picked);
    }

    expect(FileSystem.file(`${BACKING}gate.txt`).exists).toBe(true);
  });
});
