import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { FileSystemEntry, RelocationOptions } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeProgress,
} from "./byteProgressHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

/** Several 64 KiB chunks through the provider, and not a whole number of them. */
const CONTENTS = "picked move contents".repeat(20_000);

/** Stop at the first chunk of the copy that a move across backends makes, waiting for cleanup. */
async function stopMove(
  source: FileSystemEntry,
  destination: FileSystemEntry,
  options?: RelocationOptions,
) {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextRequest(10_000);
  const pending = rejection(source.move(destination, { ...options, signal: controller.signal }));

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();

    return await pending;
  } finally {
    FileSystemTestHooks.releaseRequestHold();
    await pending;
  }
}

describe("Move between file:// and Android picked folders", () => {
  const backing = setupCacheRoot("harness-saf");
  const local = setupCacheRoot("harness-move-picked");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const folder of [backing, local]) {
      for (const entry of await folder.list()) {
        await entry.remove();
      }
    }
  });

  for (const kind of ["file", "tree"]) {
    it(`stops a ${kind} move into a picked folder: the source, its URI and the folder stay as they were`, async () => {
      const source =
        kind === "file" ? local.createFile("source.txt") : local.createDirectory("source");

      const large =
        kind === "file"
          ? FileSystem.createFile(source.uri)
          : FileSystem.createFile(`${source.uri}large.txt`);

      await large.writeText(CONTENTS);
      const uri = source.uri;
      expect((await stopMove(source, tree)).code).toBe("cancelled");
      expect(source.uri).toBe(uri);
      expect(await large.text()).toBe(CONTENTS);
      expect(await tree.list()).toEqual([]);
    });
  }

  it("reports progress into a picked folder that ends at the source's size, then removes the source", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    const flush = local.createFile("flush.txt");

    const observed = observeProgress((request) =>
      source.move(tree, request).then(() => "fulfilled"),
    );

    expect(await observed.result).toBe("fulfilled");
    expectThrottledUpdates(observed, CONTENTS.length, CONTENTS.length);
    expectFinalUpdate(observed, CONTENTS.length);
    await expectNothingAfterSettle(observed, flush);
    expect(FileSystem.createFile(`${local.uri}source.txt`).exists).toBe(false);
    expect(await source.text()).toBe(CONTENTS);
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["source.txt"]);
  });

  it("keeps the old picked document after a stopped overwriting move, then replaces it", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    const uri = source.uri;
    const old = tree.createFile("source.txt");
    await old.writeText("old contents");
    expect((await stopMove(source, tree, { overwrite: true })).code).toBe("cancelled");
    expect(source.uri).toBe(uri);
    expect(await old.text()).toBe("old contents");
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["source.txt"]);
    await source.move(tree, { overwrite: true });
    expect(await source.text()).toBe(CONTENTS);
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["source.txt"]);
    expect(FileSystem.createFile(uri).exists).toBe(false);
  });

  it("stops a move out of a picked folder: the document stays, then a retry moves it", async () => {
    const document = tree.createFile("picked.txt");
    await document.writeText(CONTENTS);
    const uri = document.uri;
    const parent = local.createDirectory("destination");
    expect((await stopMove(document, parent)).code).toBe("cancelled");
    expect(document.uri).toBe(uri);
    expect(await document.text()).toBe(CONTENTS);
    expect(await parent.list()).toEqual([]);
    await document.move(parent);
    expect(document.uri).toBe(`${parent.uri}picked.txt`);
    expect(await document.text()).toBe(CONTENTS);
    expect(await tree.list()).toEqual([]);
  });

  it("renames inside one picked folder without progress", async () => {
    const document = tree.createFile("before.txt");
    await document.writeText("renamed contents");
    const flush = local.createFile("flush.txt");
    const target = FileSystem.createFile(`${TREE}/document/root%2Fafter.txt`);

    const observed = observeProgress(
      (request) => document.move(target, request).then(() => "fulfilled"),
      new AbortController().signal,
    );

    expect(await observed.result).toBe("fulfilled");
    await expectNothingAfterSettle(observed, flush);
    expect(observed.events).toEqual([]);
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["after.txt"]);
    expect(await document.text()).toBe("renamed contents");
  });
});
