import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  BACKING,
  discard,
  expectCounters,
  foreignDirectory,
  sourceUri,
} from "./pickerHarnessSupport";

/**
 * Native-side tracing for AP-17 / C1 (a pre-aborted or invalid call starts no native
 * request and presents nothing), AP-18 / M1 (an invalid or unrepresentable filter
 * fails before presentation) and the S6 rollback trace (a rejected persist commits
 * no registration). The counters are read straight from the native hooks, so a
 * missing chooser on screen is not the evidence. Each rejection group has a
 * positive control: a scripted selection stands in for the chooser and must move
 * both counters, otherwise an always-zero getter would pass every assertion.
 * The iOS-only unrepresentable-filter case is in picker.ios.harness.ts.
 */
describe("Picker native request and presentation counters", () => {
  const root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-counters/`);
  let backing: Directory;
  let source: File;
  let copyToDiscard: File | undefined;

  beforeAll(() => {
    backing = FileSystem.createDirectory(BACKING);
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("first.txt").writeText("first source\n");
    await root.remove({ idempotent: true });
    root.create();
    source = root.createFile("report.txt");
    await source.writeText("counter export fixture\n");
  });

  afterAll(async () => {
    PickerTestHooks.reset();

    if (copyToDiscard) {
      await discard(copyToDiscard);
    }

    await backing.remove({ idempotent: true });
    await root.remove({ idempotent: true });
  });

  it("starts at zero after reset", () => {
    expectCounters(0, 0);
  });

  it("positive control: a scripted pickFile moves both counters once, and reset zeroes them", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    const picked = await Picker.pickFile();

    if (picked === undefined) {
      throw new Error("expected a picked file");
    }

    copyToDiscard = picked;
    expectCounters(1, 1);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    PickerTestHooks.reset();
    expectCounters(0, 0);
  });

  it("positive control: a dismissed scripted pickFiles, pickDirectory and export each count once", async () => {
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.pickFiles()).toEqual([]);
    expectCounters(1, 1);
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.pickDirectory()).toBeUndefined();
    expectCounters(2, 2);
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.exportFile(source)).toBeUndefined();
    expectCounters(3, 3);
  });

  it("AP-17: pre-aborted calls start no native request and present nothing", async () => {
    const controller = new AbortController();
    controller.abort();
    const options = { signal: controller.signal };
    expect((await rejection(Picker.pickFile(options))).code).toBe("cancelled");
    expect((await rejection(Picker.pickFiles(options))).code).toBe("cancelled");
    expect((await rejection(Picker.pickDirectory(options))).code).toBe("cancelled");
    expect((await rejection(Picker.exportFile(source, options))).code).toBe("cancelled");
    expectCounters(0, 0);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });

  it("AP-17: a scripted selection is not consumed by a pre-aborted call", async () => {
    const controller = new AbortController();
    controller.abort();
    PickerTestHooks.scriptNextSelection([], false);
    expect((await rejection(Picker.pickFiles({ signal: controller.signal }))).code).toBe(
      "cancelled",
    );
    expectCounters(0, 0);
    expect(await Picker.pickFiles()).toEqual([]);
    expectCounters(1, 1);
  });

  it("AP-17: export validation rejections start no native request and present nothing", async () => {
    // SAFETY: deliberately forged; exportFile must reject a File this library didn't create.
    const foreign = JSON.parse('{"uri":"file:///foreign.txt","isDirectory":false}') as File;
    expect((await rejection(Picker.exportFile(foreign))).code).toBe("invalidArgument");

    for (const suggestedName of ["", "a/b.txt", "..", "bad\u0000name.txt"]) {
      expect((await rejection(Picker.exportFile(source, { suggestedName }))).code).toBe(
        "invalidArgument",
      );
    }

    expect(
      (await rejection(Picker.exportFile(source, { initialDirectory: foreignDirectory() }))).code,
    ).toBe("invalidArgument");
    expectCounters(0, 0);
  });

  it("AP-18: malformed filters reject on every pick variant with no request and no UI", async () => {
    for (const bad of [
      "nonsense",
      "image",
      "image/",
      "/png",
      "image/png/extra",
      "image png",
      "*/png",
      "image/p*",
      "image/png; charset=utf-8",
    ]) {
      expect((await rejection(Picker.pickFile({ types: [bad] }))).code).toBe("invalidArgument");
      expect((await rejection(Picker.pickFiles({ types: [bad] }))).code).toBe("invalidArgument");
      expect((await rejection(Picker.pickFile({ types: ["image/*", bad] }))).code).toBe(
        "invalidArgument",
      );
      expect((await rejection(Picker.pickFiles({ types: ["image/png", bad] }))).code).toBe(
        "invalidArgument",
      );
      expect((await rejection(Picker.pickFile({ types: [bad], mode: "open" }))).code).toBe(
        "invalidArgument",
      );
    }

    expectCounters(0, 0);
  });

  it("a foreign or wrong-kind initialDirectory starts no request and presents nothing", async () => {
    const foreign = foreignDirectory();

    expect((await rejection(Picker.pickFile({ initialDirectory: foreign }))).code).toBe(
      "invalidArgument",
    );
    expect((await rejection(Picker.pickFiles({ initialDirectory: foreign }))).code).toBe(
      "invalidArgument",
    );
    expect((await rejection(Picker.pickDirectory({ initialDirectory: foreign }))).code).toBe(
      "invalidArgument",
    );
    // SAFETY: deliberately mistyped; pickFile must reject the File put in initialDirectory.
    const options = JSON.parse("{}") as { initialDirectory: Directory };
    Object.assign(options, { initialDirectory: source });
    expect((await rejection(Picker.pickFile(options))).code).toBe("invalidArgument");
    expectCounters(0, 0);
  });

  it("a request refused because the gate is held counts as started but never presented", async () => {
    await PickerTestHooks.reservePresentation();

    try {
      expect((await rejection(Picker.pickFile())).code).toBe("invalidArgument");
      expect((await rejection(Picker.exportFile(source))).code).toBe("invalidArgument");
      expectCounters(2, 0);
    } finally {
      await PickerTestHooks.releasePresentation();
    }
  });
});

describe("Picker registrations: no committed registration after a rejected persist", () => {
  const tokens = new Set<string>();

  // Registered before the root, so the forgets run before the root is removed.
  afterAll(async () => {
    for (const token of tokens) {
      await Picker.forget(token);
    }
  });

  const root = setupCacheRoot("harness-registrations");

  it("positive control: persist adds exactly one listed token and forget removes it", async () => {
    const before = await PickerTestHooks.listRegistrations();
    const file = root.createFile("kept.txt");
    await file.writeText("kept");
    const token = await Picker.persist(file);
    tokens.add(token);
    const during = await PickerTestHooks.listRegistrations();
    expect(during.length).toBe(before.length + 1);
    expect(during).toContain(token);
    await Picker.forget(token);
    expect(await PickerTestHooks.listRegistrations()).toEqual(before);
  });

  it("S6: missing, wrong-kind and foreign entries leave the registry unchanged", async () => {
    const before = await PickerTestHooks.listRegistrations();

    const missingFile = FileSystem.createFile(`${root.uri}missing.txt`);
    const missingDirectory = FileSystem.createDirectory(`${root.uri}missing/`);
    expect((await rejection(Picker.persist(missingFile))).code).toBe("notFound");
    expect((await rejection(Picker.persist(missingDirectory))).code).toBe("notFound");

    const swappedDirectory = root.createDirectory("kind-was-directory");
    await swappedDirectory.remove();
    await FileSystem.createFile(`${root.uri}kind-was-directory`).writeText("now a file");
    const swappedFile = root.createFile("kind-was-file");
    await swappedFile.writeText("was a file");
    await swappedFile.remove();
    FileSystem.createDirectory(`${root.uri}kind-was-file/`).create();

    try {
      expect((await rejection(Picker.persist(swappedDirectory))).code).toBe("notADirectory");
      expect((await rejection(Picker.persist(swappedFile))).code).toBe("isADirectory");
    } finally {
      await FileSystem.createFile(`${root.uri}kind-was-directory`).remove({ idempotent: true });
      await FileSystem.createDirectory(`${root.uri}kind-was-file/`).remove({ idempotent: true });
    }

    const foreign = foreignDirectory();

    expect((await rejection(Picker.persist(foreign))).code).toBe("invalidArgument");

    expect(await PickerTestHooks.listRegistrations()).toEqual(before);
  });

  it("token validation failures leave the registry unchanged", async () => {
    const file = root.createFile("anchor.txt");
    await file.writeText("anchor");
    const token = await Picker.persist(file);
    tokens.add(token);
    const before = await PickerTestHooks.listRegistrations();
    expect(before).toContain(token);

    for (const bad of ["", "not-a-token", "nfm-picker:1:ios:x"]) {
      expect((await rejection(Picker.restore(bad))).code).toBe("invalidArgument");
      expect((await rejection(Picker.forget(bad))).code).toBe("invalidArgument");
    }

    expect(await PickerTestHooks.listRegistrations()).toEqual(before);
  });
});
