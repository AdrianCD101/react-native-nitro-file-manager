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

/** Resolves `false` after a few milliseconds, to race against a settling promise. */
function pause(): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(false), 5);
  });
}

/**
 * `Picker.exportFile` cases that only Android can reach: a source path swapped for a directory
 * after the File object exists, a compressed bundled asset whose size is unavailable, and an
 * abort during the copy into the destination (iOS writes nothing after its chooser). The shared
 * cases are in pickerExport.harness.ts.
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
  const { root: sources, staging } = setupScriptedDestinations();

  it("rejects an abort during the copy only after the destination is removed", async () => {
    // 128 MiB keeps the copy into the provider running long enough to abort it partway.
    const source = sources.createFile("large.bin");
    const chunk = new Uint8Array(8 * 1024 * 1024).fill(0x5a);

    for (let index = 0; index < 16; index += 1) {
      await source.writeBytes(chunk, { append: true });
    }

    const destination = backingFile("large.bin");
    destination.create();
    PickerTestHooks.scriptNextSelection([destinationUri("large.bin")], false);
    const controller = new AbortController();
    const exported = Picker.exportFile(source, { signal: controller.signal });

    const finished = exported.then(
      () => true,
      () => true,
    );

    // Abort once the first bytes reach the destination, or stop waiting if the export ended.
    while ((destination.size ?? 0) === 0) {
      if (await Promise.race([finished, pause()])) {
        break;
      }
    }

    controller.abort();
    expect((await rejection(exported)).code).toBe("cancelled");
    expect(destination.exists).toBe(false);
    expect(await names(staging)).toEqual([]);
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
  });

  it("exports a compressed bundled asset with unavailable size", async () => {
    const asset = FileSystem.file("asset:///harness/hello.txt");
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
