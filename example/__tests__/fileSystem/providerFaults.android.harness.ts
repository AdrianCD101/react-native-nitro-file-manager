import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import { code, codeOfSync, rejection, setupCacheRoot, thrown } from "../harnessSupport";

// example/android/app/src/main/java/com/nitrofilemanagerexample/HarnessDocumentsProvider.kt
const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const RELOCATIONS = ["copy", "move"] as const;

const NEW = "new tree";

const KEEP = "keep";

/** What a metadata getter reads. */
type Reading = boolean | number | string | undefined;

async function names(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

async function clear(folder: Directory): Promise<void> {
  for (const entry of await folder.list()) {
    await entry.remove();
  }
}

/** A folder created through `parent`, holding one file. */
async function folderWith(
  parent: Directory,
  name: string,
  file: string,
  text: string,
): Promise<Directory> {
  const folder = parent.createDirectory(name);
  await folder.createFile(file).writeText(text);

  return folder;
}

/**
 * One wrong provider answer about an existing picked-folder entry must not delete it. The Harness
 * provider fails one metadata query, or leaves one child out of one listing, for the document a
 * fault names (`HarnessCopyFaults`). Each fault is armed as the last step before the call, and
 * every check afterwards reads the backing folder through `file://`, which the provider never
 * sees, so nothing else can use the fault first.
 */
describe("One wrong provider answer in an Android picked folder", () => {
  const backing = setupCacheRoot("harness-saf");
  const local = setupCacheRoot("harness-provider-faults");
  const faults = setupCacheRoot("harness-copy-faults");
  const tree = FileSystem.directory(TREE);
  const backingDirectory = (path: string) => FileSystem.directory(`${backing.uri}${path}/`);
  const backingFile = (path: string) => FileSystem.file(`${backing.uri}${path}`);

  beforeEach(async () => {
    await clear(faults);
    await clear(backing);
    await clear(local);
  });

  // Also when the call never used the fault, so it cannot fire in a later test.
  afterEach(async () => {
    await clear(faults);
  });

  /**
   * After `skip` normal answers, the next metadata query for `documentId` throws, throws a
   * `SecurityException` (`deny`) or returns no cursor.
   */
  async function failMetadata(
    failure: "throw" | "deny" | "nocursor",
    documentId: string,
    skip = 0,
  ): Promise<void> {
    await faults.createFile("next-metadata").writeText(`${failure} ${skip} ${documentId}`);
  }

  /** A folder made through `file://` that the provider lists as still loading. */
  function loadingFolder(): Directory {
    backing.createDirectory("loading-folder");

    return FileSystem.directory(`${TREE}/document/root%2Floading-folder`);
  }

  /** The next child listing that holds `documentId` leaves it out. */
  async function omitFromListing(documentId: string): Promise<void> {
    await faults.createFile("next-listing").writeText(documentId);
  }

  /** The fault was used, and S and D are as the call found them. */
  async function expectUntouched(source: string, destination: string): Promise<void> {
    expect(await names(faults)).toEqual([]);
    expect(await names(backingDirectory(destination))).toEqual(["keep.txt"]);
    expect(await backingFile(`${destination}/keep.txt`).text()).toBe(KEEP);
    expect(await names(backingDirectory(source))).toEqual(["new.txt"]);
    expect(await backingFile(`${source}/new.txt`).text()).toBe(NEW);
  }

  /**
   * A Directory destination that reads as missing becomes the exact destination for a folder
   * source. With `overwrite`, that used to replace D itself, deleting everything in it. A D that
   * turns out to exist now rejects with the code the call gives without `overwrite`. A metadata
   * query that throws is not a missing D: it rejects `ioError` before anything changes (ADR 0035).
   */
  describe("a Directory destination taken as missing", () => {
    for (const [failure, answer, expected] of [
      ["throw", "throws", "ioError"],
      ["nocursor", "returns no cursor", "alreadyExists"],
    ] as const) {
      it(`copy with overwrite rejects ${expected} when D's metadata query ${answer} once`, async () => {
        const source = await folderWith(tree, "source", "new.txt", NEW);
        const destination = await folderWith(tree, "destination", "keep.txt", KEEP);
        await failMetadata(failure, "root/destination");
        expect(await code(source.copy(destination, { overwrite: true }))).toBe(expected);
        await expectUntouched("source", "destination");
        expect(await names(backing)).toEqual(["destination", "source"]);
      });
    }

    it("copy with overwrite rejects alreadyExists when the parent listing omits a D not yet found, once", async () => {
      const source = await folderWith(tree, "source", "new.txt", NEW);
      // The object that creates D holds its document and never lists the parent. Removing D drops
      // that document, so this object finds D again by listing the parent once D is back.
      const destination = tree.createDirectory("destination");
      await destination.remove();
      await folderWith(backing, "destination", "keep.txt", KEEP);
      await omitFromListing("root/destination");
      expect(await code(source.copy(destination, { overwrite: true }))).toBe("alreadyExists");
      await expectUntouched("source", "destination");
      expect(await names(backing)).toEqual(["destination", "source"]);
    });

    it("move with overwrite to another folder rejects alreadyExists when D's metadata query returns no cursor once", async () => {
      const source = await folderWith(tree.createDirectory("from"), "source", "new.txt", NEW);

      const destination = await folderWith(
        tree.createDirectory("to"),
        "destination",
        "keep.txt",
        KEEP,
      );

      await failMetadata("nocursor", "root/to/destination");
      expect(await code(source.move(destination, { overwrite: true }))).toBe("alreadyExists");
      await expectUntouched("from/source", "to/destination");
      expect(await names(backingDirectory("from"))).toEqual(["source"]);
      expect(await names(backingDirectory("to"))).toEqual(["destination"]);
    });

    it("move with overwrite in one folder rejects alreadyExists when D's metadata query returns no cursor once", async () => {
      const source = await folderWith(tree, "source", "new.txt", NEW);
      const destination = await folderWith(tree, "destination", "keep.txt", KEEP);
      await failMetadata("nocursor", "root/destination");
      expect(await code(source.move(destination, { overwrite: true }))).toBe("alreadyExists");
      await expectUntouched("source", "destination");
      expect(await names(backing)).toEqual(["destination", "source"]);
    });

    for (const relocation of RELOCATIONS) {
      const entries = relocation === "copy" ? ["destination", "source"] : ["destination"];

      it(`${relocation} with overwrite onto a missing picked D creates D with the source contents`, async () => {
        const source = await folderWith(tree, "source", "new.txt", NEW);
        const destination = FileSystem.directory(`${TREE}/document/root%2Fdestination`);
        await source[relocation](destination, { overwrite: true });
        expect(await names(backing)).toEqual(entries);
        expect(await names(backingDirectory("destination"))).toEqual(["new.txt"]);
        expect(await backingFile("destination/new.txt").text()).toBe(NEW);
      });

      it(`${relocation} with overwrite onto a missing file:// D creates D with the source contents`, async () => {
        const source = await folderWith(local, "source", "new.txt", NEW);
        const destination = FileSystem.directory(`${local.uri}destination/`);
        await source[relocation](destination, { overwrite: true });
        expect(await names(local)).toEqual(entries);
        expect(await names(destination)).toEqual(["new.txt"]);
        expect(await FileSystem.file(`${local.uri}destination/new.txt`).text()).toBe(NEW);
      });
    }

    it("copy with overwrite onto an existing D replaces only D/<name of S>", async () => {
      const source = await folderWith(tree, "source", "new.txt", NEW);
      const destination = await folderWith(tree, "destination", "keep.txt", KEEP);
      await folderWith(destination, "source", "old.txt", "old tree");
      await source.copy(destination, { overwrite: true });
      expect(await names(backing)).toEqual(["destination", "source"]);
      expect(await names(backingDirectory("destination"))).toEqual(["keep.txt", "source"]);
      expect(await backingFile("destination/keep.txt").text()).toBe(KEEP);
      expect(await names(backingDirectory("destination/source"))).toEqual(["new.txt"]);
      expect(await backingFile("destination/source/new.txt").text()).toBe(NEW);
    });
  });

  /**
   * `remove` used to ask once whether the document exists and again for its kind, so a second
   * query that failed passed the kind check and deleted a document of the other kind. An object
   * cannot be built on a document of the other kind, so each test changes the document's kind
   * through `file://` after building it.
   */
  describe("remove of a document of the other kind", () => {
    it("File remove on a folder rejects isADirectory and keeps it when the second metadata query returns no cursor", async () => {
      const file = tree.createFile("entry");
      await backingFile("entry").remove();
      await folderWith(backing, "entry", "keep.txt", KEEP);
      await failMetadata("nocursor", "root/entry", 1);
      expect(await code(file.remove())).toBe("isADirectory");
      expect(await names(backingDirectory("entry"))).toEqual(["keep.txt"]);
      expect(await backingFile("entry/keep.txt").text()).toBe(KEEP);
    });

    it("Directory remove on a file rejects notADirectory and keeps it when the second metadata query returns no cursor", async () => {
      const directory = tree.createDirectory("entry");
      await backingDirectory("entry").remove();
      await backing.createFile("entry").writeText(KEEP);
      await failMetadata("nocursor", "root/entry", 1);
      expect(await code(directory.remove())).toBe("notADirectory");
      expect(await backingFile("entry").text()).toBe(KEEP);
    });
  });

  /**
   * An entry reads as missing only when the provider answers as it does for a document that is
   * gone: no cursor, no row, or `IllegalArgumentException`. Any other failed answer rejects, and a
   * folder the provider is still loading rejects `ioError` (ADR 0035). The `throw` fault throws
   * `IllegalStateException`, so it rejects `ioError`. A folder whose name starts with `loading-`
   * lists with `EXTRA_LOADING` and is made through `file://`, so only the call under test lists it.
   * Each metadata fault must be used: a skip count that misses its query fails the test.
   */
  describe("a failed provider answer is not a missing entry", () => {
    const KINDS = ["directory", "file"] as const;

    function create(kind: (typeof KINDS)[number], name: string): Directory | File {
      return kind === "directory" ? tree.createDirectory(name) : tree.createFile(name);
    }

    for (const kind of KINDS) {
      it(`${kind} info() throws ioError when its metadata query throws`, async () => {
        const entry = create(kind, "entry");
        await failMetadata("throw", "root/entry");
        expect(codeOfSync(() => entry.info())).toBe("ioError");
        expect(await names(faults)).toEqual([]);
        expect(await names(backing)).toEqual(["entry"]);
      });

      it(`${kind} remove({ idempotent: true }) rejects ioError and keeps the entry when its metadata query throws`, async () => {
        const entry = create(kind, "entry");
        await failMetadata("throw", "root/entry");
        expect(await code(entry.remove({ idempotent: true }))).toBe("ioError");
        expect(await names(faults)).toEqual([]);
        expect(await names(backing)).toEqual(["entry"]);
      });

      it(`${kind} rename rejects ioError under the provider's name when the provider keeps another name`, async () => {
        const entry = create(kind, "entry");
        const uri = entry.uri;
        await faults.createFile("next-rename").writeText("suffix");
        const error = await rejection(entry.rename("b"));
        expect(error.code).toBe("ioError");
        expect(error.message).toContain("b-provider");
        expect(entry.uri).toBe(uri);
        expect(await names(faults)).toEqual([]);
        expect(await names(backing)).toEqual(["b-provider"]);
      });

      it(`${kind} rename resolves when the name query after the rename throws`, async () => {
        const entry = create(kind, "entry");
        await failMetadata("throw", "root/b");
        await entry.rename("b");
        expect(entry.basename).toBe("b");
        expect(await names(faults)).toEqual([]);
        expect(await names(backing)).toEqual(["b"]);
      });
    }

    it("directory info() returns exists false when its metadata query returns no cursor", async () => {
      const directory = tree.createDirectory("entry");
      await failMetadata("nocursor", "root/entry");
      expect(directory.info().exists).toBe(false);
      expect(await names(faults)).toEqual([]);
      expect(await names(backing)).toEqual(["entry"]);
    });

    it("directory metadata getters do not throw when each read's metadata query throws", async () => {
      const directory = tree.createDirectory("entry");

      const reads: Array<[string, () => Reading, Reading]> = [
        ["exists", () => directory.exists, false],
        ["modificationTime", () => directory.modificationTime, undefined],
      ];

      for (const [getter, read, expected] of reads) {
        await failMetadata("throw", "root/entry");
        expect([getter, read()]).toEqual([getter, expected]);
        expect([getter, await names(faults)]).toEqual([getter, []]);
      }
    });

    // A name with no extension, so `type` has no name to fall back on.
    it("file metadata getters do not throw when each read's metadata query throws", async () => {
      const file = tree.createFile("entry");

      const reads: Array<[string, () => Reading, Reading]> = [
        ["exists", () => file.exists, false],
        ["size", () => file.size, undefined],
        ["type", () => file.type, undefined],
        ["modificationTime", () => file.modificationTime, undefined],
      ];

      for (const [getter, read, expected] of reads) {
        await failMetadata("throw", "root/entry");
        expect([getter, read()]).toEqual([getter, expected]);
        expect([getter, await names(faults)]).toEqual([getter, []]);
      }
    });

    it("file remove() rejects ioError and keeps the file when its metadata query throws", async () => {
      const file = tree.createFile("entry");
      await failMetadata("throw", "root/entry");
      expect(await code(file.remove())).toBe("ioError");
      expect(await names(faults)).toEqual([]);
      expect(await names(backing)).toEqual(["entry"]);
    });

    it("list() and listInfo() reject ioError for a folder the provider is still loading", async () => {
      const loading = loadingFolder();
      await backingDirectory("loading-folder").createFile("a.txt").writeText(KEEP);
      expect(await code(loading.list())).toBe("ioError");
      expect(await code(loading.listInfo())).toBe("ioError");
      expect(await names(backingDirectory("loading-folder"))).toEqual(["a.txt"]);
    });

    it("createFile throws ioError and creates nothing in a folder the provider is still loading", async () => {
      const loading = loadingFolder();
      expect(codeOfSync(() => loading.createFile("a.txt"))).toBe("ioError");
      expect(await names(backingDirectory("loading-folder"))).toEqual([]);
    });

    for (const [failure, answer] of [
      ["throw", "throws"],
      ["nocursor", "returns no cursor"],
    ] as const) {
      it(`createFile throws ioError and deletes the new document when the name query after the create ${answer}`, async () => {
        await failMetadata(failure, "root/a.txt");
        expect(codeOfSync(() => tree.createFile("a.txt"))).toBe("ioError");
        expect(await names(faults)).toEqual([]);
        expect(await names(backing)).toEqual([]);
      });
    }

    it("createFile throws permissionDenied and deletes the new document when the name query after the create is denied", async () => {
      await failMetadata("deny", "root/a.txt");
      expect(codeOfSync(() => tree.createFile("a.txt"))).toBe("permissionDenied");
      expect(await names(faults)).toEqual([]);
      expect(await names(backing)).toEqual([]);
    });

    it("createFile names the document it could not delete when the name query after the create throws", async () => {
      faults.createFile("omit-delete");
      await failMetadata("throw", "root/a.txt");
      const error = thrown(() => tree.createFile("a.txt"));
      expect(error.code).toBe("ioError");
      expect(error.message).toContain(`${TREE}/document/root%2Fa.txt`);
      expect(await names(faults)).toEqual(["omit-delete"]);
      expect(await names(backing)).toEqual(["a.txt"]);
    });

    it("a folder copy with onProgress resolves with no total when the size walk's metadata query throws", async () => {
      const source = await folderWith(tree, "source", "new.txt", NEW);
      const destination = FileSystem.directory(`${local.uri}copy/`);
      const totals: Array<number | undefined> = [];
      // The size walk asks for new.txt's metadata first; the copy asks again and gets an answer.
      await failMetadata("throw", "root/source/new.txt");

      await source.copy(destination, {
        onProgress: ({ totalBytes }) => {
          totals.push(totalBytes);
        },
      });

      expect(await names(faults)).toEqual([]);
      expect(totals.length).toBeGreaterThan(0);
      expect(totals.every((total) => total === undefined)).toBe(true);
      expect(await FileSystem.file(`${local.uri}copy/new.txt`).text()).toBe(NEW);
    });

    it("copy with overwrite resolves when the name query after the install rename throws", async () => {
      const source = local.createFile("source.txt");
      await source.writeText(NEW);
      const destination = tree.createFile("destination.txt");
      await destination.writeText(KEEP);
      // The renamed copy has the old destination's ID. Its four earlier queries: the kind check,
      // the install check's row and flags, and the remove before the rename.
      await failMetadata("throw", "root/destination.txt", 4);
      await source.copy(destination, { overwrite: true });
      expect(await names(faults)).toEqual([]);
      expect(await names(backing)).toEqual(["destination.txt"]);
      expect(await backingFile("destination.txt").text()).toBe(NEW);
    });
  });
});
