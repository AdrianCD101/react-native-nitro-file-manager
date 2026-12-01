import { Platform } from "react-native";
import { beforeAll, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { FileSystemError, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import {
  OUT,
  backingFile,
  destinationUri,
  setupExportRoot,
  setupScriptedDestinations,
} from "./pickerExportHarnessSupport";
import { names } from "./pickerHarnessSupport";

/**
 * `Picker.exportFile` without a human at the chooser: validation, the shared
 * presentation gate, and scripted destinations. On Android the scripted result
 * is a document of the example's own `HarnessDocumentsProvider`, streamed into
 * exactly as a system-created document would be. On iOS the seam performs the
 * copy UIKit would otherwise do, into a `file://` destination under cache.
 * Real Files / Drive / Downloads destinations are device QA, recorded as Argent
 * e2e tests under .argent/e2e/. Android-only cases are in pickerExport.android.harness.ts.
 */
describe("Picker export validation", () => {
  const root = setupExportRoot();
  let source: File;

  beforeAll(async () => {
    source = root.createFile("report.txt");
    await source.writeText("First report fixture\n");
  });

  it("rejects a missing source with notFound and leaves the gate free", async () => {
    // `Directory.createFile` creates the child on disk, which would make this a
    // valid export and present a real chooser with nobody to answer it.
    const missing = FileSystem.createFile(`${root.uri}missing.txt`);
    expect(missing.exists).toBe(false);
    expect((await rejection(Picker.exportFile(missing))).code).toBe("notFound");
    expect((await rejection(Picker.exportFile(missing))).code).toBe("notFound");
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });

  it("rejects export while the test hook owns the shared gate, keeping the reservation", async () => {
    await PickerTestHooks.reservePresentation();

    try {
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      // The renamed export stages its copy before the gate refuses; pickerGate covers the rest.
      expect(
        (await rejection(Picker.exportFile(source, { suggestedName: "renamed.txt" }))).code,
      ).toBe("invalidArgument");
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
    } finally {
      await PickerTestHooks.releasePresentation();
    }

    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(await source.text()).toBe("First report fixture\n");
    expect(await names(FileSystem.createDirectory(PickerTestHooks.importStagingDirectory))).toEqual(
      [],
    );
  });
});

describe("Picker export with scripted destinations", () => {
  const { root, out, staging } = setupScriptedDestinations();
  let source: File;

  beforeEach(async () => {
    source = root.createFile("report.txt");
    await source.writeText("Second report fixture, different bytes\n");
  });

  it("a dismissed chooser resolves undefined, writes nothing, and leaves staging empty", async () => {
    PickerTestHooks.scriptNextSelection([], false);
    expect(await Picker.exportFile(source, { suggestedName: "renamed.txt" })).toBeUndefined();
    expect(await names(out)).toEqual([]);
    expect(await names(staging)).toEqual([]);
    expect(await source.text()).toBe("Second report fixture, different bytes\n");
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });

  it("copies the source bytes into the chosen destination and returns it opened in place", async () => {
    // Android: the system creates the empty document before the workflow streams into it.
    if (Platform.OS === "android") {
      backingFile("report.txt").create();
    }

    // This case also persists the destination, so it needs a durable picker grant.
    PickerTestHooks.scriptNextSelection([destinationUri("report.txt")], true);
    const exported = await Picker.exportFile(source);

    if (exported === undefined) {
      throw new Error("expected an exported file");
    }

    expect(exported.isDirectory).toBe(false);
    expect(exported.basename).toBe("report.txt");
    expect(exported.uri).toBe(
      Platform.OS === "android" ? destinationUri("report.txt") : `${OUT}report.txt`,
    );
    expect(await exported.text()).toBe("Second report fixture, different bytes\n");
    expect(await backingFile("report.txt").text()).toBe("Second report fixture, different bytes\n");
    expect(await source.text()).toBe("Second report fixture, different bytes\n");
    expect(await names(staging)).toEqual([]);

    // Opened in place: later writes reach the chosen location, and it can be registered.
    await exported.writeText("appended\n", { append: true });
    expect(await backingFile("report.txt").text()).toBe(
      "Second report fixture, different bytes\nappended\n",
    );
    const token = await Picker.persist(exported);

    try {
      const restored = await Picker.restore(token);

      if (restored.isDirectory) {
        throw new Error("expected a restored File");
      }

      expect(await restored.text()).toBe("Second report fixture, different bytes\nappended\n");
    } finally {
      await Picker.forget(token);
    }
  });

  it("offers a renamed copy when suggestedName differs and cleans its staging afterwards", async () => {
    if (Platform.OS === "android") {
      backingFile("renamed (copy).txt").create();
    }

    PickerTestHooks.scriptNextSelection([destinationUri("renamed (copy).txt")], false);
    const exported = await Picker.exportFile(source, { suggestedName: "renamed (copy).txt" });

    if (exported === undefined) {
      throw new Error("expected an exported file");
    }

    expect(exported.basename).toBe("renamed (copy).txt");
    expect(await exported.text()).toBe("Second report fixture, different bytes\n");
    expect(await names(staging)).toEqual([]);
    expect(source.exists).toBe(true);
    expect(source.basename).toBe("report.txt");
  });

  it("rejects when the destination cannot be written and keeps the source intact", async () => {
    let error: FileSystemError;

    if (Platform.OS === "ios") {
      // No staging for an unchanged name, so the first sink the seam opens is the destination.
      PickerTestHooks.scriptNextSelection([destinationUri("failing.txt")], false);
      PickerTestHooks.failImportWrite(1);
      error = await rejection(Picker.exportFile(source));
      expect(error.code).toBe("ioError");
    } else {
      // The harness provider refuses every write mode for `readonly-` documents.
      backingFile("readonly-export.txt").create();
      PickerTestHooks.scriptNextSelection([destinationUri("readonly-export.txt")], false);
      error = await rejection(Picker.exportFile(source));
      expect(error.code).toBe("permissionDenied");
    }

    expect(await names(staging)).toEqual([]);
    expect(await source.text()).toBe("Second report fixture, different bytes\n");
    expect(await PickerTestHooks.hasPresentation()).toBe(false);

    // The next export still works once the destination is usable.
    if (Platform.OS === "android") {
      backingFile("after-failure.txt").create();
    }

    PickerTestHooks.scriptNextSelection([destinationUri("after-failure.txt")], false);
    const exported = await Picker.exportFile(source);

    if (exported === undefined) {
      throw new Error("expected an exported file");
    }

    expect(await exported.text()).toBe("Second report fixture, different bytes\n");
  });
});
