import { beforeAll, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File, FileSystemEntry } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeCancelledAtHold,
  observeCopy,
} from "./byteProgressHarnessSupport";
import type { ObservedProgress } from "./byteProgressHarnessSupport";

const MIB = 1024 * 1024;

/** Many 64 KiB chunks, and not a whole number of them, so the last chunk is short. */
const SIZE = 8 * MIB + 123;

/** The tree below holds one large file, a 5-byte file and an empty one. */
const TREE_SIZE = SIZE + 5;

describe("Copy progress", () => {
  const root = setupCacheRoot("harness-copy-progress");
  const targets = FileSystem.createDirectory(`${root.uri}targets/`);
  let large: File;
  let empty: File;
  let tree: Directory;
  let emptyTree: Directory;

  beforeAll(async () => {
    const bytes = new Uint8Array(SIZE);
    bytes.fill(0x61);
    large = root.createFile("large.bin");
    await large.writeBytes(bytes.buffer);
    empty = root.createFile("empty.bin");
    await empty.writeText("");
    tree = root.createDirectory("tree");
    await tree.createFile("large.bin").writeBytes(bytes.buffer);
    const nested = tree.createDirectory("nested");
    await nested.createFile("small.txt").writeText("small");
    await nested.createDirectory("deeper").createFile("empty.txt").writeText("");
    tree.createDirectory("empty-folder");
    emptyTree = root.createDirectory("empty-tree");
  });

  beforeEach(async () => {
    await targets.remove({ idempotent: true });
    targets.create();
  });

  /** A resolved copy: throttled updates with the expected total, a final update, then silence. */
  async function expectCompleted(observed: ObservedProgress, size: number): Promise<void> {
    expect(await observed.result).toBe("fulfilled");
    expectThrottledUpdates(observed, size, size);
    expectFinalUpdate(observed, size);
    await expectNothingAfterSettle(observed, large);
  }

  /** A copy that rejected before its commit: no final update, nothing left, then silence. */
  async function expectStopped(
    observed: ObservedProgress,
    target: FileSystemEntry,
    size: number,
  ): Promise<void> {
    // The first chunk always reports (the throttle starts open) before the worker parks, and JS
    // receives it ahead of the rejection.
    expect(observed.events.length).toBeGreaterThan(0);
    expectThrottledUpdates(observed, size, size);
    expect(observed.events.filter((event) => event.bytesDone >= size)).toEqual([]);
    expect(target.exists).toBe(false);
    await expectNothingAfterSettle(observed, large);
  }

  it("reports bytes that never go down and a final update equal to the size, for direct and listed copies", async () => {
    const into = targets.createDirectory("into");
    const between = targets.createDirectory("between");
    const listedSources = await root.list();
    const listedTargets = await targets.list();
    const listedLarge = listedSources.find((entry) => entry.basename === large.basename);
    const listedInto = listedTargets.find((entry) => entry.basename === into.basename);
    const listedBetween = listedTargets.find((entry) => entry.basename === between.basename);

    if (listedLarge === undefined || listedInto === undefined || listedBetween === undefined) {
      throw new Error("Missing listed entries");
    }

    const direct = FileSystem.createFile(`${targets.uri}direct.bin`);
    const fromListed = FileSystem.createFile(`${targets.uri}listed.bin`);

    // Source, destination, and where the copy lands: the plain copy, then copyTo, copyFrom and
    // copyBetween on the listings.
    const routes: Array<[FileSystemEntry, FileSystemEntry, File]> = [
      [large, direct, direct],
      [listedLarge, fromListed, fromListed],
      [large, listedInto, FileSystem.createFile(`${into.uri}large.bin`)],
      [listedLarge, listedBetween, FileSystem.createFile(`${between.uri}large.bin`)],
    ];

    for (const [source, to, copied] of routes) {
      await expectCompleted(observeCopy(source, to), SIZE);
      expect(copied.size).toBe(SIZE);
    }
  });

  it("reports the folder's getSize total in its first update and in its last", async () => {
    expect(await tree.getSize()).toBe(TREE_SIZE);
    const target = FileSystem.createDirectory(`${targets.uri}tree/`);
    const observed = observeCopy(tree, target);
    await expectCompleted(observed, TREE_SIZE);
    expect(observed.events[0]?.totalBytes).toBe(TREE_SIZE);
    expect(await target.getSize()).toBe(TREE_SIZE);
  });

  it("counts the bytes written to the temporary copy of an overwrite", async () => {
    const file = targets.createFile("overwrite.bin");
    await file.writeText("old file");
    await expectCompleted(observeCopy(large, file, { overwrite: true }), SIZE);
    expect(file.size).toBe(SIZE);

    const folder = targets.createDirectory("tree");
    await folder.createFile("old.txt").writeText("old folder");
    // An existing destination directory receives the child named "tree", which replaces it.
    const observed = observeCopy(tree, targets, { overwrite: true });
    await expectCompleted(observed, TREE_SIZE);
    expect(observed.events[0]?.totalBytes).toBe(TREE_SIZE);
    expect((await folder.list()).map((entry) => entry.basename).sort()).toEqual([
      "empty-folder",
      "large.bin",
      "nested",
    ]);
  });

  it("reports one final update of zero bytes for an empty file and an empty folder", async () => {
    const routes: Array<[FileSystemEntry, FileSystemEntry]> = [
      [empty, FileSystem.createFile(`${targets.uri}empty.bin`)],
      [emptyTree, FileSystem.createDirectory(`${targets.uri}empty-tree/`)],
    ];

    for (const [source, to] of routes) {
      const observed = observeCopy(source, to);
      expect(await observed.result).toBe("fulfilled");
      expect(observed.events).toEqual([{ bytesDone: 0, totalBytes: 0 }]);
      await expectNothingAfterSettle(observed, large);
    }
  });

  it("sends no final update, and nothing after it rejects, when cancelled at the hold", async () => {
    const routes: Array<[FileSystemEntry, FileSystemEntry, number]> = [
      [large, FileSystem.createFile(`${targets.uri}held.bin`), SIZE],
      [tree, FileSystem.createDirectory(`${targets.uri}held-tree/`), TREE_SIZE],
    ];

    for (const [source, to, size] of routes) {
      const observed = await observeCancelledAtHold((options) =>
        source.copy(to, options).then(() => "fulfilled"),
      );

      await expectStopped(observed, to, size);
    }
  });

  it("sends no final update, and nothing after it fails, when the hold times out", async () => {
    const routes: Array<[FileSystemEntry, FileSystemEntry, number]> = [
      [large, FileSystem.createFile(`${targets.uri}timeout.bin`), SIZE],
      [tree, FileSystem.createDirectory(`${targets.uri}timeout-tree/`), TREE_SIZE],
    ];

    for (const [source, to, size] of routes) {
      FileSystemTestHooks.holdNextRequest(100);
      const observed = observeCopy(source, to);

      try {
        expect(await observed.result).toBe("ioError");
      } finally {
        FileSystemTestHooks.releaseRequestHold();
      }

      await expectStopped(observed, to, size);
    }
  });
});
