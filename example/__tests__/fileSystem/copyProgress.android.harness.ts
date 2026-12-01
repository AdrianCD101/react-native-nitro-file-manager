import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { FileSystemEntry } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeCopy,
} from "./byteProgressHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

/** Several 64 KiB chunks through the provider, and not a whole number of them. */
const CONTENTS = "picked progress".repeat(40_000);

describe("Copy progress on Android", () => {
  const content = setupCacheRoot("harness-content");
  const targets = setupCacheRoot("harness-copy-progress-android");
  const backing = setupCacheRoot("harness-saf");
  const faults = setupCacheRoot("harness-copy-faults");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const folder of [targets, backing, faults]) {
      for (const entry of await folder.list()) {
        await entry.remove();
      }
    }
  });

  afterEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }
  });

  // A provider document served through a pipe has no known size, and a folder holding a
  // compressed asset has no known total.
  it("reports no totalBytes when a size is unknown, then a final update with every byte written", async () => {
    await content.createFile("pipe-copy-progress.txt").writeText("abc");

    const pipe = FileSystem.createFile(
      "content://com.nitrofilemanagerexample.harness/pipe-copy-progress.txt",
    );

    const sources = [
      { source: pipe, to: FileSystem.createFile(`${targets.uri}pipe.txt`), size: 3 },
      {
        // hello.txt (26 bytes, compressed) and nested/deep.txt (4 bytes).
        source: FileSystem.createDirectory("asset:///harness/"),
        to: FileSystem.createDirectory(`${targets.uri}assets/`),
        size: 30,
      },
    ];

    for (const { source, to, size } of sources) {
      const observed = observeCopy(source, to);
      expect(await observed.result).toBe("fulfilled");
      expectThrottledUpdates(observed, size, undefined);
      expectFinalUpdate(observed, size);
      await expectNothingAfterSettle(observed, pipe);
    }
  });

  it("counts each byte once into a picked folder, including an overwrite the provider makes in place", async () => {
    const local = targets.createFile("source.txt");
    await local.writeText(CONTENTS);
    const folder = targets.createDirectory("folder");
    await folder.createDirectory("nested").createFile("new.txt").writeText(CONTENTS);
    await folder.createFile("small.txt").writeText("small");
    const swap = tree.createFile("swap.txt");
    await swap.writeText("old contents");
    const inPlace = tree.createFile("in-place.txt");
    await inPlace.writeText("old contents");
    const size = CONTENTS.length;

    // Source, destination, total, and a provider fault. Without rename support the provider cannot
    // take the temporary copy, so the copy rewrites the old document in place after counting the
    // temporary copy.
    const cases: Array<[FileSystemEntry, FileSystemEntry, number, string | undefined]> = [
      [local, swap, size, undefined],
      [local, inPlace, size, "omit-rename"],
      [folder, tree, size + 5, undefined],
    ];

    for (const [source, to, total, fault] of cases) {
      if (fault !== undefined) {
        faults.createFile(fault);
      }

      const observed = observeCopy(source, to, { overwrite: true });
      expect(await observed.result).toBe("fulfilled");
      expect(observed.events[0]?.totalBytes).toBe(total);
      expectThrottledUpdates(observed, total, total);
      expectFinalUpdate(observed, total);
      await expectNothingAfterSettle(observed, local);

      for (const entry of await faults.list()) {
        await entry.remove();
      }
    }

    expect(await FileSystem.createFile(swap.uri).text()).toBe(CONTENTS);
    expect(await inPlace.text()).toBe(CONTENTS);
    expect(await FileSystem.createFile(`${TREE}/document/root%2Ffolder%2Fsmall.txt`).text()).toBe(
      "small",
    );
  });
});
