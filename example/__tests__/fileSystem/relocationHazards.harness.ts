import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code, codeOfSync, setupCacheRoot } from "../harnessSupport";

const RELOCATIONS = ["copy", "move"] as const;

async function names(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

/**
 * A copy or move must never land on its own source, even when one side reaches it through a
 * symlinked folder (ADR 0023). In each test `b` is a symlink to `a`. The library never follows
 * a symlink at the leaf, so `b` itself is refused as a destination folder; every hazard below
 * puts the alias above the destination. A rejection must come before anything is created,
 * written or removed, and a relocation that is not a hazard keeps the destination as written.
 */
describe("Relocation hazards through a symlinked folder", () => {
  const base = setupCacheRoot("harness-relocation-aliases");
  let root: Directory;
  let sequence = 0;
  const directory = (path: string) => FileSystem.createDirectory(`${root.uri}${path}/`);
  const file = (path: string) => FileSystem.createFile(`${root.uri}${path}`);

  beforeEach(() => {
    root = FileSystem.createDirectory(`${base.uri}case-${++sequence}/`);
    directory("a").create({ intermediates: true });
    FileSystemTestHooks.createCacheSymlink(`${root.uri}b`, `${root.uri}a`);
  });

  afterEach(async () => {
    // Removal unlinks b without following it.
    await root.remove({ idempotent: true });
  });

  for (const relocation of RELOCATIONS) {
    it(`rejects a ${relocation} of a folder onto itself through the alias`, async () => {
      directory("a/p/x").create({ intermediates: true });
      await file("a/p/x/keep.txt").writeText("keep");
      const source = directory("a/p/x");

      // b/p exists, so a destination of b/p resolves to b/p/x: the source under another name.
      expect(await code(source[relocation](directory("b/p"), { overwrite: true }))).toBe(
        "invalidArgument",
      );

      expect(source.uri).toBe(`${root.uri}a/p/x/`);
      expect(await file("a/p/x/keep.txt").text()).toBe("keep");
      expect(await names(directory("a/p"))).toEqual(["x"]);
      expect(await names(directory("a/p/x"))).toEqual(["keep.txt"]);
    });

    it(`rejects a ${relocation} onto a folder that holds the source through the alias`, async () => {
      directory("a/p/x/x").create({ intermediates: true });
      await file("a/p/x/x/keep.txt").writeText("keep");
      await file("a/p/x/other.txt").writeText("other");
      const source = directory("a/p/x/x");

      // b/p/x exists, so a destination of b/p resolves to b/p/x: a/p/x, which holds the source.
      expect(await code(source[relocation](directory("b/p"), { overwrite: true }))).toBe(
        "invalidArgument",
      );
      expect(await code(source[relocation](directory("b/p")))).toBe("invalidArgument");

      expect(source.uri).toBe(`${root.uri}a/p/x/x/`);
      expect(await file("a/p/x/x/keep.txt").text()).toBe("keep");
      expect(await file("a/p/x/other.txt").text()).toBe("other");
      expect(await names(directory("a/p"))).toEqual(["x"]);
      expect(await names(directory("a/p/x"))).toEqual(["other.txt", "x"]);
      expect(await names(directory("a/p/x/x"))).toEqual(["keep.txt"]);
    });

    it(`rejects a ${relocation} of a folder into its own subtree through the alias`, async () => {
      await file("a/keep.txt").writeText("keep");
      const source = directory("a");

      // A missing Directory is the exact destination. b/sub is a/sub, inside the source; for
      // b/missing/sub the check resolves b, the deepest folder that exists, and appends the rest.
      expect(await code(source[relocation](directory("b/sub")))).toBe("invalidArgument");
      expect(await code(source[relocation](directory("b/missing/sub")))).toBe("invalidArgument");

      expect(source.uri).toBe(`${root.uri}a/`);
      expect(await names(directory("a"))).toEqual(["keep.txt"]);
    });

    it(`rejects a ${relocation} of a file onto itself through the alias`, async () => {
      await file("a/f.txt").writeText("keep");
      const source = file("a/f.txt");

      expect(await code(source[relocation](file("b/f.txt"), { overwrite: true }))).toBe(
        "invalidArgument",
      );

      expect(source.uri).toBe(`${root.uri}a/f.txt`);
      expect(await file("a/f.txt").text()).toBe("keep");
      expect(await names(directory("a"))).toEqual(["f.txt"]);
    });

    it(`rejects a ${relocation} of listed entries onto the source through the alias`, async () => {
      directory("a/p/x/y").create({ intermediates: true });
      await file("a/p/x/y/keep.txt").writeText("keep");
      // Listed entries relocate through their listing. a/p/x lists y; b/p lists x, which is a/p/x.
      const [listedSource] = await directory("a/p/x").list();
      const [listedHolder] = await directory("b/p").list();

      if (!listedSource.isDirectory || !listedHolder.isDirectory) {
        throw new Error("Expected folders");
      }

      // From a listing, into one, and between two: each lands on b/p/x/y, the source itself.
      const overwrite = { overwrite: true };
      expect([
        await code(listedSource[relocation](directory("b/p/x"), overwrite)),
        await code(directory("a/p/x/y")[relocation](listedHolder, overwrite)),
        await code(listedSource[relocation](listedHolder, overwrite)),
      ]).toEqual(["invalidArgument", "invalidArgument", "invalidArgument"]);

      expect(listedSource.uri).toBe(`${root.uri}a/p/x/y/`);
      expect(await file("a/p/x/y/keep.txt").text()).toBe("keep");
      expect(await names(directory("a/p/x"))).toEqual(["y"]);
    });
  }

  it("refuses the alias itself as a Directory", () => {
    // b is the symlink, and a symlink at the leaf is never followed, so Directory("b") cannot
    // even be made, let alone be a destination.
    expect(codeOfSync(() => directory("b"))).toBe("invalidPath");
  });

  it("moves through the alias and keeps the destination as written", async () => {
    await file("a/f.txt").writeText("file");
    directory("a/d").create();
    await file("a/d/keep.txt").writeText("folder");
    const movedFile = file("a/f.txt");
    const movedFolder = directory("a/d");

    await movedFile.move(file("b/g.txt"));
    await movedFolder.move(directory("b/e"));

    expect(movedFile.uri).toBe(`${root.uri}b/g.txt`);
    expect(movedFolder.uri).toBe(`${root.uri}b/e/`);
    expect(await movedFile.text()).toBe("file");
    expect(await file("b/e/keep.txt").text()).toBe("folder");
    expect(await names(directory("a"))).toEqual(["e", "g.txt"]);
  });

  it("rejects a copy into the source's subtree as given, however the volume spells it", async () => {
    directory("Src").create();
    await file("Src/keep.txt").writeText("keep");

    // On a case-insensitive volume, such as the iOS Simulator on a default macOS disk, src is Src,
    // and resolving the destination's parent spells it Src. The paths as given still show sub
    // inside src, so that must be enough to reject.
    expect(await code(directory("src").copy(directory("src/sub")))).toBe("invalidArgument");

    expect(await names(directory("Src"))).toEqual(["keep.txt"]);
  });

  it("checks a source whose parent folder cannot be read", async () => {
    directory("a/locked/d").create({ intermediates: true });
    await file("a/locked/d/keep.txt").writeText("keep");
    await file("a/locked/f.txt").writeText("file");
    const locked = `${root.uri}a/locked/`;
    // As with a picked item whose parent lies outside its grant, the check cannot open a/locked,
    // so it resolves the source through the source itself: the copy still works, and the alias
    // still cannot hide the source.
    FileSystemTestHooks.setCacheFolderReadable(locked, false);

    try {
      await file("a/locked/f.txt").copy(file("a/copied.txt"));
      expect(await code(directory("a/locked/d").copy(directory("b/locked/d/sub")))).toBe(
        "invalidArgument",
      );
    } finally {
      FileSystemTestHooks.setCacheFolderReadable(locked, true);
    }

    expect(await file("a/copied.txt").text()).toBe("file");
    expect(await names(directory("a/locked/d"))).toEqual(["keep.txt"]);
  });
});
