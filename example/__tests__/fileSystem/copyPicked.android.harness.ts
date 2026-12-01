import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code, setupCacheRoot } from "../harnessSupport";
import { stopCopy } from "./copyCancelHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const CONTENTS = "picked copy contents".repeat(20_000);

describe("Copy in Android picked locations", () => {
  const backing = setupCacheRoot("harness-saf");
  const local = setupCacheRoot("harness-copy-picked");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const entry of await backing.list()) {
      await entry.remove();
    }

    for (const entry of await local.list()) {
      await entry.remove();
    }
  });

  it("keeps the old picked document and removes staging after a stopped overwrite", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = tree.createFile("target.txt");
    await target.writeText("old contents");
    expect((await stopCopy(source, target, { overwrite: true })).code).toBe("cancelled");
    expect(await target.text()).toBe("old contents");
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["target.txt"]);
    await source.copy(target, { overwrite: true });
    expect(await FileSystem.createFile(target.uri).text()).toBe(CONTENTS);
  });

  it("removes a stopped file in a picked folder before settling and retries", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = FileSystem.createFile(`${TREE}/document/root%2Ftarget.txt`);
    expect((await stopCopy(source, target)).code).toBe("cancelled");
    expect(await tree.list()).toEqual([]);
    await source.copy(target);
    expect(await target.text()).toBe(CONTENTS);
  });

  for (const overwrite of [false, true]) {
    for (const failure of ["cancelled", "ioError"]) {
      it(`cleans a picked tree after ${failure}, overwrite ${overwrite}, and retries`, async () => {
        const source = local.createDirectory("source");
        await source.createDirectory("nested").createFile("new.txt").writeText(CONTENTS);

        if (overwrite) {
          const old = tree.createDirectory("source");
          await old.createFile("old.txt").writeText("old tree");
        }

        try {
          if (failure === "cancelled") {
            expect((await stopCopy(source, tree, { overwrite })).code).toBe("cancelled");
          } else {
            FileSystemTestHooks.holdNextRequest(100);
            expect(await code(source.copy(tree, { overwrite }))).toBe("ioError");
          }

          expect((await tree.list()).map((entry) => entry.basename)).toEqual(
            overwrite ? ["source"] : [],
          );

          if (overwrite) {
            const old = FileSystem.createDirectory(`${TREE}/document/root%2Fsource`);
            expect((await old.list()).map((entry) => entry.basename)).toEqual(["old.txt"]);
            expect(
              await FileSystem.createFile(`${TREE}/document/root%2Fsource%2Fold.txt`).text(),
            ).toBe("old tree");
          }

          await source.copy(tree, { overwrite });
          expect(
            await FileSystem.createFile(`${TREE}/document/root%2Fsource%2Fnested%2Fnew.txt`).text(),
          ).toBe(CONTENTS);
          expect(
            (await FileSystem.createDirectory(`${TREE}/document/root%2Fsource`).list()).map(
              (entry) => entry.basename,
            ),
          ).toEqual(["nested"]);
          expect((await tree.list()).map((entry) => entry.basename)).toEqual(["source"]);
        } finally {
          FileSystemTestHooks.releaseRequestHold();
        }
      });
    }
  }

  it("keeps the old picked file after an overwrite timeout and retries without a signal", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = tree.createFile("target.txt");
    await target.writeText("old contents");
    FileSystemTestHooks.holdNextRequest(100);

    try {
      expect(await code(source.copy(target, { overwrite: true }))).toBe("ioError");
      expect(await target.text()).toBe("old contents");
      expect((await tree.list()).map((entry) => entry.basename)).toEqual(["target.txt"]);
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe(CONTENTS);
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }
  });

  it("overwrites a bare picked document in place and retains partial content after a stop", async () => {
    const source = local.createFile("source.txt");
    await source.writeText(CONTENTS);
    await backing.createFile("bare.txt").writeText("old contents");

    const target = FileSystem.createFile(
      "content://com.nitrofilemanagerexample.documents/document/root%2Fbare.txt",
    );

    expect((await stopCopy(source, target, { overwrite: true })).code).toBe("cancelled");
    expect(target.exists).toBe(true);
    expect(await target.text()).toBe(CONTENTS.slice(0, 65_536));
    await source.copy(target, { overwrite: true });
    expect(await target.text()).toBe(CONTENTS);
    expect((await tree.list()).map((entry) => entry.basename)).toEqual(["bare.txt"]);
  });
});
