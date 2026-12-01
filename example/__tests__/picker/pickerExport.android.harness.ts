import { describe, expect, it } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import {
  backingFile,
  destinationUri,
  setupExportRoot,
  setupScriptedDestinations,
} from "./pickerExportHarnessSupport";
import { names } from "./pickerHarnessSupport";

/**
 * `Picker.exportFile` cases that only Android can reach: a source path swapped for a directory
 * after the File object exists, and a compressed bundled asset whose size is unavailable. The
 * shared cases are in pickerExport.harness.ts.
 */
describe("Picker export validation", () => {
  const root = setupExportRoot();

  it("rejects a source replaced by a directory without presenting", async () => {
    const replaced = root.createFile("replaced.txt");
    await replaced.remove();
    root.createDirectory("replaced.txt");
    expect((await rejection(Picker.exportFile(replaced))).code).toBe("isADirectory");
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });
});

describe("Picker export with scripted destinations", () => {
  const { staging } = setupScriptedDestinations();

  it("exports a compressed bundled asset with unavailable size", async () => {
    const asset = FileSystem.createFile("asset:///harness/hello.txt");
    expect(asset.exists).toBe(true);
    expect(asset.size).toBeUndefined();
    backingFile("asset-copy.txt").create();
    PickerTestHooks.scriptNextSelection([destinationUri("asset-copy.txt")], false);
    const exported = await Picker.exportFile(asset, { suggestedName: "asset-copy.txt" });

    if (exported === undefined) {
      throw new Error("expected an exported asset");
    }

    expect(await exported.text()).toBe("Hello from the app bundle.");
    expect(await backingFile("asset-copy.txt").text()).toBe("Hello from the app bundle.");
    expect(backingFile("asset-copy.txt").size).toBe(26);
    expect(await asset.text()).toBe("Hello from the app bundle.");
    expect(asset.size).toBeUndefined();
    expect(await names(staging)).toEqual([]);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });
});
