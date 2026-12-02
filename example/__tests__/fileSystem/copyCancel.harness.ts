import { Platform } from "react-native";
import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { FileHandle } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code, rejection, setupCacheRoot } from "../harnessSupport";
import { cancelCopy, stopCopy } from "./copyCancelHarnessSupport";

const CONTENTS = "copy contents".repeat(20_000);

/**
 * ADR-0018's fallback sets the old tree aside, installs the staged tree, then removes the old
 * tree. iOS takes it only when the atomic swap fails, so the seam forces it there.
 */
function forceSwapFallback(): void {
  if (Platform.OS === "ios") {
    FileSystemTestHooks.forceNextCopySwapFallback();
  }
}

function resetSwapFallback(): void {
  if (Platform.OS === "ios") {
    FileSystemTestHooks.resetCopySwapFallback();
  }
}

describe("Copy cancellation", () => {
  const root = setupCacheRoot("harness-copy-cancel");
  beforeEach(async () => {
    await root.remove({ idempotent: true });
    root.create();
  });

  it("removes a stopped file before settling and immediately retries, including a listed child", async () => {
    const source = root.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = FileSystem.file(`${root.uri}target.txt`);
    await cancelCopy(source, target);
    expect(await target.text()).toBe(CONTENTS);
    const listed = (await root.list()).find((entry) => entry.basename === source.basename);

    if (listed === undefined) {
      throw new Error("Missing listed child");
    }

    await target.remove();
    await cancelCopy(listed, target);
    expect(await target.text()).toBe(CONTENTS);
  });

  it("removes a stopped tree with nested children before settling and immediately retries", async () => {
    const source = root.createDirectory("source");
    const nested = source.createDirectory("nested");
    await nested.createFile("large.txt").writeText(CONTENTS);
    await nested.createDirectory("deeper").createFile("small.txt").writeText("small");
    const target = FileSystem.directory(`${root.uri}target/`);
    await cancelCopy(source, target);
    expect(await FileSystem.file(`${target.uri}nested/large.txt`).text()).toBe(CONTENTS);
    expect(await FileSystem.file(`${target.uri}nested/deeper/small.txt`).text()).toBe("small");
  });

  it("cleans up after a held copy fails without cancellation", async () => {
    const source = root.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = FileSystem.file(`${root.uri}target.txt`);
    FileSystemTestHooks.holdNextRequest(100);

    try {
      expect(await code(source.copy(target))).toBe("ioError");
      expect(target.exists).toBe(false);
      await source.copy(target);
      expect(await target.text()).toBe(CONTENTS);
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }
  });

  it("cancels and retries a bundled source", async () => {
    const source = FileSystem.file(`${FileSystem.bundleDirectory}publish-fixture.txt`);
    const target = FileSystem.file(`${root.uri}bundle-target.txt`);
    await cancelCopy(source, target);
    expect(await target.text()).toBe(await source.text());
  });

  it("removes the entire partial tree on a hold timeout", async () => {
    const source = root.createDirectory("timeout-source");
    await source.createDirectory("nested").createFile("large.txt").writeText(CONTENTS);
    const target = FileSystem.directory(`${root.uri}timeout-target/`);
    FileSystemTestHooks.holdNextRequest(100);

    try {
      expect(await code(source.copy(target))).toBe("ioError");
      expect(target.exists).toBe(false);
      await source.copy(target);
      expect(await FileSystem.file(`${target.uri}nested/large.txt`).text()).toBe(CONTENTS);
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }
  });

  it("keeps a completed copy after abort", async () => {
    const source = root.createFile("source.txt");
    await source.writeText(CONTENTS);
    const target = FileSystem.file(`${root.uri}target.txt`);
    const controller = new AbortController();
    await source.copy(target, { signal: controller.signal });
    controller.abort();
    expect(await target.text()).toBe(CONTENTS);
  });

  it("installs the staged file over the destination only after copying completes", async () => {
    const source = root.createFile("source.txt");
    await source.writeText(CONTENTS);
    const parent = root.createDirectory("destination");
    const target = parent.createFile("target.txt");
    await target.writeText("old contents");
    const oldHandle = target.open();
    let stagedHandle: FileHandle | undefined;

    FileSystemTestHooks.holdNextRequest(10_000);
    const pending = code(source.copy(target, { overwrite: true }));

    try {
      await FileSystemTestHooks.awaitRequestHold(5000);
      const siblings = await parent.list();
      const staged = siblings.find((entry) => entry.basename.startsWith(".nfm-copy-"));

      if (staged === undefined || staged.isDirectory) {
        throw new Error("Expected a staged file beside the destination");
      }

      expect(siblings.map((entry) => entry.basename).sort()).toEqual([
        staged.basename,
        "target.txt",
      ]);
      expect(await target.text()).toBe("old contents");
      stagedHandle = staged.open("readwrite");
      expect(stagedHandle.getSize()).toBeGreaterThan(0);
      expect(stagedHandle.getSize()).toBeLessThan(CONTENTS.length);

      FileSystemTestHooks.releaseRequestHold();
      expect(await pending).toBe("fulfilled");
      expect((await parent.list()).map((entry) => entry.basename)).toEqual(["target.txt"]);
      expect(await target.text()).toBe(CONTENTS);
      expect(new TextDecoder().decode(oldHandle.readBytes(12))).toBe("old contents");

      // A write through the staged handle reaches the installed file only if it was renamed in.
      stagedHandle.writeBytes(new Uint8Array([0x58]).buffer);
      expect(await target.text()).toBe(`X${CONTENTS.slice(1)}`);
      expect(await source.text()).toBe(CONTENTS);
    } finally {
      FileSystemTestHooks.releaseRequestHold();

      try {
        await pending;
      } finally {
        stagedHandle?.close();
        oldHandle.close();
      }
    }
  });

  for (const sourceKind of ["local", "bundled"]) {
    it(`keeps an existing file after stopping an overwrite from a ${sourceKind} source`, async () => {
      const local = root.createFile("overwrite-source.txt");
      await local.writeText(CONTENTS);

      const source =
        sourceKind === "local"
          ? local
          : FileSystem.file(`${FileSystem.bundleDirectory}publish-fixture.txt`);

      const target = root.createFile("overwrite-target.txt");
      await target.writeText("existing file");
      expect((await stopCopy(source, target, { overwrite: true })).code).toBe("cancelled");
      expect(await target.text()).toBe("existing file");
      expect((await root.list()).map((entry) => entry.basename).sort()).toEqual([
        "overwrite-source.txt",
        "overwrite-target.txt",
      ]);
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe(await source.text());
    });

    it(`keeps an existing file after an overwrite timeout from a ${sourceKind} source`, async () => {
      const local = root.createFile("overwrite-source.txt");
      await local.writeText(CONTENTS);

      const source =
        sourceKind === "local"
          ? local
          : FileSystem.file(`${FileSystem.bundleDirectory}publish-fixture.txt`);

      const target = root.createFile("overwrite-target.txt");
      await target.writeText("existing file");
      FileSystemTestHooks.holdNextRequest(100);

      try {
        expect(await code(source.copy(target, { overwrite: true }))).toBe("ioError");
        expect(await target.text()).toBe("existing file");
        expect((await root.list()).map((entry) => entry.basename).sort()).toEqual([
          "overwrite-source.txt",
          "overwrite-target.txt",
        ]);
      } finally {
        FileSystemTestHooks.releaseRequestHold();
      }
    });
  }

  for (const failure of ["cancelled", "ioError"]) {
    it(`preserves the old tree and removes staging after an overwrite ${failure}`, async () => {
      const source = root.createDirectory("source");
      await source.createDirectory("nested").createFile("new.txt").writeText(CONTENTS);
      const parent = root.createDirectory("destination");
      const target = parent.createDirectory("source");
      await target.createDirectory("old").createFile("keep.txt").writeText("old content");

      try {
        if (failure === "cancelled") {
          expect((await stopCopy(source, parent, { overwrite: true })).code).toBe("cancelled");
        } else {
          FileSystemTestHooks.holdNextRequest(100);
          expect(await code(source.copy(parent, { overwrite: true }))).toBe("ioError");
        }

        expect(await FileSystem.file(`${target.uri}old/keep.txt`).text()).toBe("old content");
        expect((await target.list()).map((entry) => entry.basename)).toEqual(["old"]);
        expect((await parent.list()).map((entry) => entry.basename)).toEqual(["source"]);
        await source.copy(parent, { overwrite: true });
        expect((await target.list()).map((entry) => entry.basename)).toEqual(["nested"]);
        expect(await FileSystem.file(`${target.uri}nested/new.txt`).text()).toBe(CONTENTS);
        expect((await parent.list()).map((entry) => entry.basename)).toEqual(["source"]);
      } finally {
        FileSystemTestHooks.releaseRequestHold();
      }
    });
  }

  it("restores the old tree and rejects when installing the staged tree fails", async () => {
    // Only empty files, so the copy has no chunk and parks just before its commit.
    const source = root.createDirectory("source");
    source.createDirectory("nested").createFile("new.txt");
    const parent = root.createDirectory("destination");
    const target = parent.createDirectory("source");
    await target.createDirectory("old").createFile("keep.txt").writeText("old content");
    forceSwapFallback();
    FileSystemTestHooks.holdNextRequest(10_000);
    const pending = rejection(source.copy(parent, { overwrite: true }));

    try {
      await FileSystemTestHooks.awaitRequestHold(5000);
      const staged = (await parent.list()).find((entry) => entry.basename.startsWith(".nfm-copy-"));

      if (staged === undefined || !staged.isDirectory) {
        throw new Error("Expected a staged tree beside the destination");
      }

      // With the staged tree gone, the install fails after the old tree is set aside.
      await staged.remove();
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }

    try {
      const error = await pending;
      expect(error.code).toBe("notFound");
      expect(error.message).toContain("Replace copy");
      expect((await parent.list()).map((entry) => entry.basename)).toEqual(["source"]);
      expect((await target.list()).map((entry) => entry.basename)).toEqual(["old"]);
      expect(await FileSystem.file(`${target.uri}old/keep.txt`).text()).toBe("old content");
    } finally {
      resetSwapFallback();
    }
  });

  it("resolves with the new tree in place when removing the old tree fails after the install", async () => {
    const source = root.createDirectory("source");
    await source.createDirectory("nested").createFile("new.txt").writeText("new content");
    const parent = root.createDirectory("destination");
    const target = parent.createDirectory("source");
    const locked = target.createDirectory("locked");
    await locked.createFile("keep.txt").writeText("old content");
    // A folder that cannot be listed cannot be removed.
    FileSystemTestHooks.setCacheFolderReadable(locked.uri, false);
    let leftover: string | undefined;
    forceSwapFallback();

    try {
      await source.copy(parent, { overwrite: true });
      const names = (await parent.list()).map((entry) => entry.basename).sort();
      leftover = names.find((name) => name.startsWith(".nfm-copy-old-"));
      expect(names).toEqual([leftover, "source"]);
      expect((await target.list()).map((entry) => entry.basename)).toEqual(["nested"]);
      expect(await FileSystem.file(`${target.uri}nested/new.txt`).text()).toBe("new content");
    } finally {
      resetSwapFallback();

      const folder =
        leftover === undefined ? locked : FileSystem.directory(`${parent.uri}${leftover}/locked/`);

      if (folder.exists) {
        FileSystemTestHooks.setCacheFolderReadable(folder.uri, true);
      }
    }

    expect(await FileSystem.file(`${parent.uri}${leftover}/locked/keep.txt`).text()).toBe(
      "old content",
    );
  });

  it("removes a new file created with overwrite enabled after a stop", async () => {
    const source = root.createFile("new-overwrite-source.txt");
    await source.writeText(CONTENTS);
    const target = FileSystem.file(`${root.uri}new-overwrite-target.txt`);
    expect((await stopCopy(source, target, { overwrite: true })).code).toBe("cancelled");
    expect(target.exists).toBe(false);
  });

  it("preserves an existing destination directory and its unrelated children after a stop", async () => {
    const source = root.createDirectory("source");
    await source.createDirectory("nested").createFile("large.txt").writeText(CONTENTS);
    const target = root.createDirectory("destination");
    const sibling = target.createFile("keep.txt");
    await sibling.writeText("keep sibling");
    const nested = target.createDirectory("keep-folder");
    const child = nested.createFile("keep-child.txt");
    await child.writeText("keep nested child");
    expect((await stopCopy(source, target)).code).toBe("cancelled");
    expect(target.exists).toBe(true);
    expect(nested.exists).toBe(true);
    expect(await sibling.text()).toBe("keep sibling");
    expect(await child.text()).toBe("keep nested child");
    expect(FileSystem.directory(`${target.uri}source/`).exists).toBe(false);
  });

  for (const kind of ["file", "tree"]) {
    it(`parks an empty ${kind} copy before completion and cleans up after cancellation or timeout`, async () => {
      const source =
        kind === "file" ? root.createFile("empty-file") : root.createDirectory("empty-tree");

      if (source.isDirectory) {
        source.createFile("empty-child");
        source.createDirectory("empty-folder").createFile("nested-empty-child");
      }

      const target =
        kind === "file"
          ? FileSystem.file(`${root.uri}empty-target`)
          : FileSystem.directory(`${root.uri}empty-target/`);

      expect((await stopCopy(source, target)).code).toBe("cancelled");
      expect(target.exists).toBe(false);
      FileSystemTestHooks.holdNextRequest(100);

      try {
        const error = await rejection(source.copy(target));
        expect(error.code).toBe("ioError");
        expect(error.message.toLowerCase()).toContain("request hold timed out");
        expect(target.exists).toBe(false);
        await source.copy(target);
        expect(target.exists).toBe(true);
      } finally {
        FileSystemTestHooks.releaseRequestHold();
      }
    });
  }

  for (const kind of ["file", "tree"]) {
    for (const failure of ["cancelled", "ioError"]) {
      it(`appends a ${kind} cleanup failure while keeping the ${failure} code`, async () => {
        const file = root.createFile("cleanup-source.txt");
        await file.writeText(CONTENTS);
        const folder = root.createDirectory("cleanup-source");
        await folder.createFile("large.txt").writeText(CONTENTS);
        const source = kind === "file" ? file : folder;

        const target =
          kind === "file"
            ? FileSystem.file(`${root.uri}cleanup-target`)
            : FileSystem.directory(`${root.uri}cleanup-target/`);

        FileSystemTestHooks.failNextCopyCleanup();

        try {
          let error;

          if (failure === "cancelled") {
            error = await stopCopy(source, target);
          } else {
            FileSystemTestHooks.holdNextRequest(100);
            error = await rejection(source.copy(target));
          }

          expect(error.code).toBe(failure);
          expect(error.message).toContain("copy cleanup failed");
          expect(error.message).toContain("permissionDenied");
          expect(error.message).toContain("Injected copy cleanup failure");
          expect(target.exists).toBe(true);
          await target.remove();
          await source.copy(target);
          expect(target.exists).toBe(true);
        } finally {
          FileSystemTestHooks.releaseRequestHold();
          FileSystemTestHooks.resetCopyCleanupFault();
        }
      });
    }
  }
});
