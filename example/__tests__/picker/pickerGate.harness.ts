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

/**
 * AP-16: a second pick while the first chooser is up rejects `invalidArgument` and
 * leaves the first chooser alone, and a fresh pick works afterwards. This is the
 * library's gate logic only: `reservePresentation` takes the real shared gate with no
 * OS UI. That a real system chooser holds the gate is proven by AS-13 on Android and
 * the AP-16 iOS flow, not here.
 */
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

  it("every pick variant and export rejects invalidArgument, presents nothing, and leaves the gate held", async () => {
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
      expect(`${label}: ${error.code}`).toBe(`${label}: invalidArgument`);
      // The first chooser is unchanged: still held, and nothing was presented.
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      expect(PickerTestHooks.presentationsStarted).toBe(0);
    }

    expect(await names(staging)).toEqual([]);
    expect(await names(published)).toEqual(importsBefore);
    expect(await source.text()).toBe("gate source\n");
  });

  it("seam property: a scripted selection stands in for the chooser and does not consult the gate", async () => {
    // The scripted branch runs before the gate on both platforms, so only unscripted calls
    // prove the gate logic. Pin the property so nobody reads a scripted pick as gate evidence.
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

    expect((await rejection(Picker.pickFile())).code).toBe("invalidArgument");
  });

  it("after the first chooser goes away a fresh pick works, then the gate is free again", async () => {
    await reserve();
    expect((await rejection(Picker.pickFile())).code).toBe("invalidArgument");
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

    expect(FileSystem.createFile(`${BACKING}gate.txt`).exists).toBe(true);
  });
});
