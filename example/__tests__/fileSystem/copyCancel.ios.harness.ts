import { describe, expect, it } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { FileSystemTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import { stopCopy } from "./copyCancelHarnessSupport";

const CONTENTS = "security-scoped copy".repeat(10_000);

function outsideContainerUri(): string {
  const match = /^(file:\/\/.*\/data)\/Containers\/Data\/Application\/[^/]+\//.exec(
    FileSystem.cacheDirectory,
  );

  if (match === null) {
    throw new Error(`Unexpected cache directory ${FileSystem.cacheDirectory}`);
  }

  return `${match[1]}/tmp/nfm-copy-picked/`;
}

describe("Copy cancellation with an iOS security-scoped source", () => {
  const targets = setupCacheRoot("harness-copy-picked-targets");

  it("retains access through cancellation and retry, then releases the picked holder", async () => {
    const backing = FileSystem.createDirectory(outsideContainerUri());
    let picked: File | undefined;
    let token: string | undefined;
    PickerTestHooks.reset();

    try {
      await backing.remove({ idempotent: true });
      backing.create({ intermediates: true });
      const original = backing.createFile("picked.txt");
      await original.writeText(CONTENTS);
      PickerTestHooks.scriptNextSelection([original.uri], false);
      picked = await Picker.pickFile({ mode: "open" });

      if (picked === undefined) {
        throw new Error("Expected a picked file");
      }

      token = await Picker.persist(picked);
      await Picker.forget(token);
      token = undefined;
      expect(PickerTestHooks.grantsAcquired - PickerTestHooks.grantsReleased).toBe(1);
      const target = FileSystem.createFile(`${targets.uri}picked.txt`);
      expect((await stopCopy(picked, target)).code).toBe("cancelled");
      expect(target.exists).toBe(false);
      expect(PickerTestHooks.grantsAcquired - PickerTestHooks.grantsReleased).toBe(1);
      await picked.copy(target);
      expect(await target.text()).toBe(CONTENTS);
    } finally {
      if (picked !== undefined) {
        nativeEntryOf(picked).dispose();
      }

      if (token !== undefined) {
        await Picker.forget(token);
      }

      await PickerTestHooks.listRegistrations();
      expect(PickerTestHooks.grantsReleased).toBe(PickerTestHooks.grantsAcquired);
      PickerTestHooks.reset();
      await backing.remove({ idempotent: true });
    }
  });
});

describe("iOS folder overwrite fallback", () => {
  const root = setupCacheRoot("harness-copy-swap-fallback");

  it("installs a tree at a missing destination when directory swaps are unsupported", async () => {
    const source = root.createDirectory("missing-source");
    await source.createFile("new.txt").writeText("new content");
    const target = FileSystem.createDirectory(`${root.uri}missing-target/`);
    FileSystemTestHooks.forceNextCopySwapFallback();

    try {
      await source.copy(target, { overwrite: true });
      expect(await FileSystem.createFile(`${target.uri}new.txt`).text()).toBe("new content");
      expect((await root.list()).map((entry) => entry.basename).sort()).toEqual([
        "missing-source",
        "missing-target",
      ]);
    } finally {
      FileSystemTestHooks.resetCopySwapFallback();
    }
  });

  it("replaces the entire old tree and leaves no staging when directory swaps are unsupported", async () => {
    const source = root.createDirectory("source");
    await source.createDirectory("nested").createFile("new.txt").writeText("new content");
    const parent = root.createDirectory("destination");
    const target = parent.createDirectory("source");
    await target.createDirectory("old").createFile("keep.txt").writeText("old content");
    FileSystemTestHooks.forceNextCopySwapFallback();

    try {
      await source.copy(parent, { overwrite: true });
      expect((await target.list()).map((entry) => entry.basename)).toEqual(["nested"]);
      expect(await FileSystem.createFile(`${target.uri}nested/new.txt`).text()).toBe("new content");
      expect((await parent.list()).map((entry) => entry.basename)).toEqual(["source"]);
      expect(await FileSystem.createFile(`${source.uri}nested/new.txt`).text()).toBe("new content");
    } finally {
      FileSystemTestHooks.resetCopySwapFallback();
    }
  });
});
