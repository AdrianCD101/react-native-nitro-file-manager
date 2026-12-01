import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type {
  Directory,
  FileSystemEntry,
  RelocationOptions,
} from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import type { MoveHoldStage } from "../../../test-hooks/testing";
import { code, rejection, setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeProgress,
} from "./byteProgressHarnessSupport";
import type { ObservedProgress } from "./byteProgressHarnessSupport";

/** Several 64 KiB chunks, and not a whole number of them. */
const CONTENTS = "move contents".repeat(20_000);

/**
 * Every simulator and emulator directory the tests reach is on one volume, so a move there is a
 * rename. The cross-volume seam makes the next `file://` rename refuse as if it crossed volumes,
 * so the move copies and then removes its source. Only the copy phase can be stopped.
 */
async function stopMoveAcrossVolumes(
  source: FileSystemEntry,
  destination: FileSystemEntry,
  options?: RelocationOptions,
) {
  const controller = new AbortController();
  FileSystemTestHooks.forceNextMoveAcrossVolumes();
  FileSystemTestHooks.holdNextRequest(10_000);
  const pending = rejection(source.move(destination, { ...options, signal: controller.signal }));

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();

    return await pending;
  } finally {
    FileSystemTestHooks.releaseRequestHold();
    FileSystemTestHooks.resetMoveAcrossVolumes();
    await pending;
  }
}

function moveAcrossVolumes(
  source: FileSystemEntry,
  destination: FileSystemEntry,
  options?: RelocationOptions,
): ObservedProgress {
  FileSystemTestHooks.forceNextMoveAcrossVolumes();

  return observeProgress((request) =>
    source.move(destination, { ...options, ...request }).then(() => "fulfilled"),
  );
}

/** The contents `makeSource` writes, read wherever the entry now is. */
async function expectSourceContents(entry: FileSystemEntry): Promise<void> {
  if (entry.isDirectory) {
    expect(await FileSystem.createFile(`${entry.uri}nested/large.txt`).text()).toBe(CONTENTS);
    expect(await FileSystem.createFile(`${entry.uri}small.txt`).text()).toBe("small");
  } else {
    expect(await FileSystem.createFile(entry.uri).text()).toBe(CONTENTS);
  }
}

/** Where a source named "source" lands when moved into `parent`. */
function moved(parent: Directory, kind: string): FileSystemEntry {
  return kind === "file"
    ? FileSystem.createFile(`${parent.uri}source`)
    : FileSystem.createDirectory(`${parent.uri}source/`);
}

/** Puts an old entry where the move will land, as a file or a folder holding `old.txt`. */
async function seedOld(old: FileSystemEntry): Promise<void> {
  if (old.isDirectory) {
    FileSystem.createDirectory(old.uri).create();
    await FileSystem.createFile(`${old.uri}old.txt`).writeText("old");
  } else {
    await FileSystem.createFile(old.uri).writeText("old");
  }
}

/** The old entry `seedOld` made is still there, unchanged. */
async function expectOld(old: FileSystemEntry): Promise<void> {
  const file = old.isDirectory
    ? FileSystem.createFile(`${old.uri}old.txt`)
    : FileSystem.createFile(old.uri);

  expect(await file.text()).toBe("old");
}

async function abortMoveAt(
  stage: MoveHoldStage,
  source: FileSystemEntry,
  destination: FileSystemEntry,
  inspect: () => Promise<void>,
): Promise<string> {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextMoveAt(stage, 10_000);
  const pending = code(source.move(destination, { overwrite: true, signal: controller.signal }));
  let releasedWhileParked: boolean;
  let result: string;

  try {
    await FileSystemTestHooks.awaitMoveHold(stage, 5000);
    await inspect();
    controller.abort();
  } finally {
    releasedWhileParked = FileSystemTestHooks.releaseMoveHold(stage);
    result = await pending;
  }

  expect(releasedWhileParked).toBe(true);

  return result;
}

describe("Move cancellation and progress", () => {
  const root = setupCacheRoot("harness-move-cancel");

  beforeEach(async () => {
    FileSystemTestHooks.resetMoveAcrossVolumes();
    await root.remove({ idempotent: true });
    root.create();
  });

  /** A file, or a folder holding a large nested file and a small one. */
  async function makeSource(kind: string, name = "source"): Promise<FileSystemEntry> {
    if (kind === "file") {
      const file = root.createFile(name);
      await file.writeText(CONTENTS);

      return file;
    }

    const folder = root.createDirectory(name);
    await folder.createDirectory("nested").createFile("large.txt").writeText(CONTENTS);
    await folder.createFile("small.txt").writeText("small");

    return folder;
  }

  it("rejects an already-aborted signal and leaves the source, the destination and the URI", async () => {
    const controller = new AbortController();
    controller.abort();

    for (const kind of ["file", "tree"]) {
      const source = await makeSource(kind, `aborted-${kind}`);
      const uri = source.uri;
      const parent = root.createDirectory(`aborted-${kind}-destination`);
      expect((await rejection(source.move(parent, { signal: controller.signal }))).code).toBe(
        "cancelled",
      );
      expect(source.uri).toBe(uri);
      await expectSourceContents(source);
      expect(await parent.list()).toEqual([]);
    }
  });

  it("moves within one volume as one rename that reports no progress, on every route", async () => {
    for (const name of ["direct", "to", "from", "between"]) {
      await root.createFile(`${name}.txt`).writeText(name);
    }

    const into = root.createDirectory("into");
    const flush = root.createFile("flush.txt");
    const listed = await root.list();

    const find = (name: string) => {
      const entry = listed.find((child) => child.basename === name);

      if (entry === undefined) {
        throw new Error(`Missing listed ${name}`);
      }

      return entry;
    };

    // Source, destination, and the URI the source should end at: the plain move, then moveTo,
    // moveFrom and moveBetween on the listing.
    const routes: Array<[FileSystemEntry, FileSystemEntry, string]> = [
      [
        FileSystem.createFile(`${root.uri}direct.txt`),
        FileSystem.createFile(`${root.uri}direct-moved.txt`),
        `${root.uri}direct-moved.txt`,
      ],
      [find("to.txt"), into, `${into.uri}to.txt`],
      [FileSystem.createFile(`${root.uri}from.txt`), find("into"), `${into.uri}from.txt`],
      [find("between.txt"), find("into"), `${into.uri}between.txt`],
    ];

    for (const [source, to, uri] of routes) {
      const observed = observeProgress(
        (request) => source.move(to, request).then(() => "fulfilled"),
        new AbortController().signal,
      );

      expect(await observed.result).toBe("fulfilled");
      await expectNothingAfterSettle(observed, flush);
      expect(observed.events).toEqual([]);
      expect(source.uri).toBe(uri);
    }

    expect((await into.list()).map((entry) => entry.basename).sort()).toEqual([
      "between.txt",
      "from.txt",
      "to.txt",
    ]);
  });

  it("keeps a completed move, renamed or copied, after a late abort", async () => {
    for (const acrossVolumes of [false, true]) {
      const source = await makeSource("file", `late-${acrossVolumes}`);
      const target = FileSystem.createFile(`${root.uri}late-${acrossVolumes}-target`);
      const controller = new AbortController();

      if (acrossVolumes) {
        FileSystemTestHooks.forceNextMoveAcrossVolumes();
      }

      await source.move(target, { signal: controller.signal });
      controller.abort();
      expect(source.uri).toBe(target.uri);
      expect(await target.text()).toBe(CONTENTS);
      expect(FileSystem.createFile(`${root.uri}late-${acrossVolumes}`).exists).toBe(false);
    }
  });

  it("keeps a successful rename when abort lands before the native commit", async () => {
    const source = root.createFile("source.txt");
    await source.writeText("new");
    const original = FileSystem.createFile(source.uri);
    const destination = root.createFile("target.txt");
    await destination.writeText("old");

    const result = await abortMoveAt("after-rename", source, destination, async () => {
      expect(original.exists).toBe(false);
      expect(await destination.text()).toBe("new");
      expect(source.uri).toBe(original.uri);
    });

    expect(result).toBe("fulfilled");
    expect(source.uri).toBe(destination.uri);
    expect(original.exists).toBe(false);
    expect(await destination.text()).toBe("new");
  });

  for (const stage of ["before-destination-removal", "during-destination-removal"] as const) {
    it(`handles an abort at ${stage} for a non-empty destination tree`, async () => {
      const source = root.createDirectory("source");
      await source.createFile("new.txt").writeText("new");
      const original = FileSystem.createDirectory(source.uri);
      const parent = root.createDirectory("destination");
      const target = parent.createDirectory("source");
      await target.createFile("old-a.txt").writeText("old a");
      await target.createFile("old-b.txt").writeText("old b");

      const result = await abortMoveAt(stage, source, parent, async () => {
        const names = (await target.list()).map((entry) => entry.basename).sort();

        if (stage === "before-destination-removal") {
          expect(names).toEqual(["old-a.txt", "old-b.txt"]);
        } else {
          expect(names).toHaveLength(1);
          expect(["old-a.txt", "old-b.txt"]).toContain(names[0]);
        }

        expect(original.exists).toBe(true);
      });

      if (stage === "before-destination-removal") {
        expect(result).toBe("cancelled");
        expect(source.uri).toBe(original.uri);
        expect(await FileSystem.createFile(`${original.uri}new.txt`).text()).toBe("new");
        expect(await FileSystem.createFile(`${target.uri}old-a.txt`).text()).toBe("old a");
        expect(await FileSystem.createFile(`${target.uri}old-b.txt`).text()).toBe("old b");
      } else {
        expect(result).toBe("fulfilled");
        expect(source.uri).toBe(target.uri);
        expect(original.exists).toBe(false);
        expect((await target.list()).map((entry) => entry.basename)).toEqual(["new.txt"]);
        expect(await FileSystem.createFile(`${target.uri}new.txt`).text()).toBe("new");
      }
    });
  }

  it("finishes a cross-volume move when abort lands during source removal", async () => {
    const source = root.createDirectory("source");
    await source.createFile("a.txt").writeText("a");
    await source.createFile("b.txt").writeText("b");
    const original = FileSystem.createDirectory(source.uri);
    const target = FileSystem.createDirectory(`${root.uri}target/`);
    FileSystemTestHooks.forceNextMoveAcrossVolumes();

    try {
      const result = await abortMoveAt("during-source-removal", source, target, async () => {
        const remaining = await original.list();
        expect(remaining).toHaveLength(1);
        expect(["a.txt", "b.txt"]).toContain(remaining[0]?.basename);
        expect(await FileSystem.createFile(`${target.uri}a.txt`).text()).toBe("a");
        expect(await FileSystem.createFile(`${target.uri}b.txt`).text()).toBe("b");
      });

      expect(result).toBe("fulfilled");
      expect(source.uri).toBe(target.uri);
      expect(original.exists).toBe(false);
      expect(await FileSystem.createFile(`${target.uri}a.txt`).text()).toBe("a");
      expect(await FileSystem.createFile(`${target.uri}b.txt`).text()).toBe("b");
    } finally {
      FileSystemTestHooks.resetMoveAcrossVolumes();
    }
  });

  for (const kind of ["file", "tree"]) {
    for (const overwrite of [false, true]) {
      it(`stops a ${kind} move across volumes (overwrite ${overwrite}): source, URI and destination stay, then a retry succeeds`, async () => {
        const source = await makeSource(kind);
        const uri = source.uri;
        const parent = root.createDirectory("destination");
        const old = moved(parent, kind);

        if (overwrite) {
          await seedOld(old);
        }

        expect((await stopMoveAcrossVolumes(source, parent, { overwrite })).code).toBe("cancelled");
        expect(source.uri).toBe(uri);
        await expectSourceContents(source);
        // Nothing new is left beside the old entry: no partial copy and no temporary copy.
        expect((await parent.list()).map((entry) => entry.basename)).toEqual(
          overwrite ? ["source"] : [],
        );

        if (overwrite) {
          await expectOld(old);
        }

        FileSystemTestHooks.forceNextMoveAcrossVolumes();
        await source.move(parent, { overwrite });
        expect(source.uri).toBe(old.uri);
        await expectSourceContents(source);
        expect((await root.list()).map((entry) => entry.basename)).toEqual(["destination"]);

        if (old.isDirectory) {
          expect(
            (await FileSystem.createDirectory(old.uri).list())
              .map((entry) => entry.basename)
              .sort(),
          ).toEqual(["nested", "small.txt"]);
        }
      });
    }
  }

  it("leaves the source and the destination after a hold timeout during a move across volumes", async () => {
    const source = await makeSource("file");
    const uri = source.uri;
    const parent = root.createDirectory("destination");
    FileSystemTestHooks.forceNextMoveAcrossVolumes();
    FileSystemTestHooks.holdNextRequest(100);

    try {
      expect(await code(source.move(parent))).toBe("ioError");
      expect(source.uri).toBe(uri);
      await expectSourceContents(source);
      expect(await parent.list()).toEqual([]);
    } finally {
      FileSystemTestHooks.releaseRequestHold();
      FileSystemTestHooks.resetMoveAcrossVolumes();
    }
  });

  it("stops a listed child's move across volumes", async () => {
    await makeSource("file");
    const parent = root.createDirectory("destination");
    const listed = (await root.list()).find((entry) => entry.basename === "source");

    if (listed === undefined) {
      throw new Error("Missing listed source");
    }

    const uri = listed.uri;
    expect((await stopMoveAcrossVolumes(listed, parent)).code).toBe("cancelled");
    expect(listed.uri).toBe(uri);
    await expectSourceContents(listed);
    expect(await parent.list()).toEqual([]);
  });

  it("reports a move across volumes like a copy, ending at the source's size once the source is gone", async () => {
    const flush = root.createFile("flush.txt");

    for (const kind of ["file", "tree"]) {
      const source = await makeSource(kind, `progress-${kind}`);
      const original = source.uri;
      const size = kind === "file" ? CONTENTS.length : CONTENTS.length + 5;
      const parent = root.createDirectory(`progress-${kind}-destination`);
      const observed = moveAcrossVolumes(source, parent);
      expect(await observed.result).toBe("fulfilled");
      // A folder copy walks its source first, so its first update already carries the total.
      expect(observed.events[0]?.totalBytes).toBe(size);
      expectThrottledUpdates(observed, size, size);
      expectFinalUpdate(observed, size);
      await expectNothingAfterSettle(observed, flush);
      expect(source.uri).not.toBe(original);
      expect(
        kind === "file"
          ? FileSystem.createFile(original).exists
          : FileSystem.createDirectory(original).exists,
      ).toBe(false);
      await expectSourceContents(source);
    }
  });
});
