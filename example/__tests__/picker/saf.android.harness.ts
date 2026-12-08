import { describe, it, expect, beforeEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot, thrown } from "../harnessSupport";

/**
 * Storage Access Framework backend (Phase 7, first slice). The example app's
 * `HarnessDocumentsProvider` serves `cacheDir/harness-saf/` as one tree with
 * path-shaped document IDs plus the two root-level AP-3 aliases, so the suite
 * seeds and checks the tree through `file://` and drives it through `content://`
 * tree URIs the way a picked directory would be.
 */
const AUTHORITY = "com.nitrofilemanagerexample.documents";

const TREE_URI = `content://${AUTHORITY}/tree/root`;

const BACKING = `${FileSystem.cacheDirectory}harness-saf/`;

/** The tree-document URI our provider gives a path below the root. */
function documentUri(relativePath: string): string {
  return `${TREE_URI}/document/${encodeURIComponent(`root/${relativePath}`)}`;
}

describe("SAF tree backend", () => {
  const backing = setupCacheRoot("harness-saf");
  let tree: Directory;

  beforeEach(async () => {
    for (const entry of await backing.list()) {
      await entry.remove();
    }

    tree = FileSystem.directory(TREE_URI);
  });

  describe("identity", () => {
    it("findEntry resolves tree files and directories and reports missing documents", () => {
      const file = backing.createFile("found.txt");
      backing.createDirectory("found-directory");
      expect(FileSystem.findEntry(TREE_URI)?.uri).toBe(tree.uri);
      expect(FileSystem.findEntry(documentUri(file.basename))?.isDirectory).toBe(false);
      expect(FileSystem.findEntry(documentUri("found-directory"))?.isDirectory).toBe(true);
      expect(FileSystem.findEntry(documentUri("missing"))).toBeUndefined();
      expect(FileSystem.findEntry(documentUri("missing/parent/child"))).toBeUndefined();
    });

    it("resolves the granted tree as a directory", () => {
      expect(tree.uri).toBe(`${TREE_URI}/document/root`);
      expect(tree.isDirectory).toBe(true);
      expect(tree.exists).toBe(true);
      expect(tree.basename).toBe("harness-saf");
      expect(tree.parentUri).toBeUndefined();
      expect(tree.info().isDirectory).toBe(true);
    });

    it("resolves tree documents by kind through FileSystem.entry", () => {
      backing.createFile("a.txt");
      backing.createDirectory("sub");
      const file = FileSystem.entry(documentUri("a.txt"));
      const directory = FileSystem.entry(documentUri("sub"));
      expect(file.isDirectory).toBe(false);
      expect(directory.isDirectory).toBe(true);
      expect(file.basename).toBe("a.txt");
      expect(directory.basename).toBe("sub");
      expect(thrown(() => FileSystem.entry(documentUri("missing"))).code).toBe("notFound");
    });

    it("rejects the wrong kind of object for a document", () => {
      backing.createFile("a.txt");
      backing.createDirectory("sub");
      expect(thrown(() => FileSystem.directory(documentUri("a.txt"))).code).toBe("notADirectory");
      expect(thrown(() => FileSystem.file(documentUri("sub"))).code).toBe("isADirectory");
    });

    it("reports metadata and the provider type", async () => {
      const seeded = backing.createFile("report.json");
      await seeded.writeText('{"ok":true}');
      const file = FileSystem.file(documentUri("report.json"));
      expect(file.exists).toBe(true);
      expect(file.size).toBe(11);
      expect(file.type).toBe("application/json");
      expect(file.modificationTime).toEqual(expect.any(Number));
      const missing = FileSystem.file(documentUri("missing.txt"));
      expect(missing.exists).toBe(false);
      expect(missing.size).toBeUndefined();
      expect((await rejection(missing.text())).code).toBe("notFound");
    });
  });

  describe("duplicate display names", () => {
    it("exposes two root aliases with distinct IDs and backing bytes", async () => {
      const first = backing.createDirectory("first").createFile("report.txt");
      const second = backing.createDirectory("second").createFile("report.txt");
      await first.writeText("First report fixture\n");
      await second.writeText("Second report fixture, different bytes\n");

      const listedReports = (await tree.list()).filter((entry) => entry.basename === "report.txt");
      expect(listedReports).toHaveLength(2);

      const firstAlias = FileSystem.file(documentUri("ap3-first/report.txt"));
      const secondAlias = FileSystem.file(documentUri("ap3-second/report.txt"));
      expect(firstAlias.uri).not.toBe(secondAlias.uri);
      expect(firstAlias.basename).toBe("report.txt");
      expect(secondAlias.basename).toBe("report.txt");
      expect(Array.from(new Uint8Array(await firstAlias.bytes()))).toEqual(
        Array.from(new Uint8Array(await first.bytes())),
      );
      expect(Array.from(new Uint8Array(await secondAlias.bytes()))).toEqual(
        Array.from(new Uint8Array(await second.bytes())),
      );
    });
  });

  describe("listing and creation", () => {
    it("measures nested documents, counting bytes when the provider omits size", async () => {
      expect(await tree.getSize()).toBe(0);
      await backing.createFile("a.txt").writeText("abc");
      const file = backing.createDirectory("nested").createFile("unknown-size.bin");
      await file.writeBytes(new Uint8Array(128 * 1024 + 7).buffer);
      expect(FileSystem.file(documentUri("nested/unknown-size.bin")).size).toBeUndefined();
      expect(await tree.getSize()).toBe(128 * 1024 + 10);
      expect(await tree.getSize()).toBe(await backing.getSize());
    });

    it("rejects the size calculation when a descendant cannot be listed", async () => {
      await backing.createFile("a.txt").writeText("abc");
      backing.createDirectory("unlistable-folder");
      expect((await rejection(tree.getSize())).code).toBe("permissionDenied");
    });

    it("lists children with kinds and parent URIs", async () => {
      backing.createFile("a.txt");
      backing.createDirectory("sub");
      const children = await tree.list();
      const names = children.map((child) => child.basename).sort();
      expect(names).toEqual(["a.txt", "sub"]);
      const sub = children.find((child) => child.basename === "sub");
      expect(sub?.isDirectory).toBe(true);
      expect(sub?.uri).toBe(documentUri("sub"));
      expect(sub?.parentUri).toBe(tree.uri);
    });

    it("creates files and directories through the provider", async () => {
      const file = tree.createFile("created.txt");
      expect(file.uri).toBe(documentUri("created.txt"));
      expect(file.exists).toBe(true);
      expect(FileSystem.file(`${BACKING}created.txt`).exists).toBe(true);

      const sub = tree.createDirectory("nested");
      expect(sub.uri).toBe(documentUri("nested"));
      const deep = sub.createFile("deep.txt");
      expect(deep.uri).toBe(documentUri("nested/deep.txt"));
      expect(deep.parentUri).toBe(sub.uri);
      expect((await sub.list()).map((child) => child.basename)).toEqual(["deep.txt"]);
    });

    it("rejects duplicate creation", () => {
      tree.createFile("dup.txt");
      expect(thrown(() => tree.createFile("dup.txt")).code).toBe("alreadyExists");
      tree.createDirectory("dupdir");
      expect(thrown(() => tree.createDirectory("dupdir")).code).toBe("alreadyExists");
      expect(thrown(() => tree.createDirectory("dup.txt")).code).toBe("notADirectory");
    });

    it("preserves an existing tree and its contents during idempotent creation", async () => {
      const directory = FileSystem.directory(documentUri("kept"));
      directory.create({ idempotent: true });
      const file = directory.createFile("keep.txt");
      await file.writeText("preserve me");
      const uri = directory.uri;

      expect(tree.create({ idempotent: true })).toBeUndefined();
      expect(directory.create({ idempotent: true })).toBeUndefined();
      expect(directory.uri).toBe(uri);
      expect(await file.text()).toBe("preserve me");
      expect((await tree.list()).map((entry) => entry.uri)).toEqual([uri]);
      expect(thrown(() => directory.create({ idempotent: false })).code).toBe("alreadyExists");
    });

    it("rejects idempotent directory creation when a file occupies its URI", async () => {
      const directory = FileSystem.directory(documentUri("taken"));
      const file = tree.createFile("taken");
      await file.writeText("preserve me");
      expect(thrown(() => directory.create({ idempotent: true })).code).toBe("notADirectory");
      expect(await file.text()).toBe("preserve me");
    });

    it("creates missing parents only with intermediates", () => {
      const deep = FileSystem.file(documentUri("a/b/c.txt"));
      expect(deep.exists).toBe(false);
      expect(thrown(() => deep.create()).code).toBe("notFound");
      tree.createDirectory("x");
      const grandchild = FileSystem.directory(documentUri("x/y/z"));
      grandchild.create({ intermediates: true });
      expect(grandchild.exists).toBe(true);
      expect(FileSystem.directory(`${BACKING}x/y/z/`).exists).toBe(true);
    });
  });

  describe("contents", () => {
    it("writes and reads text, bytes, and base64", async () => {
      const file = tree.createFile("data.txt");
      await file.writeText("hello");
      expect(await file.text()).toBe("hello");
      await file.writeText(" world", { append: true });
      expect(await file.text()).toBe("hello world");
      expect(await FileSystem.file(`${BACKING}data.txt`).text()).toBe("hello world");
      await file.writeText("replaced");
      expect(await file.text()).toBe("replaced");
      expect(new Uint8Array(await file.bytes()).length).toBe(8);
      expect(await file.base64()).toBe("cmVwbGFjZWQ=");
      expect(await file.hash("md5")).toBe("91bb248359043fe98416e259c9bdf10d");
    });

    it("creates a missing file on write when the parent exists", async () => {
      const file = FileSystem.file(documentUri("fresh.txt"));
      await file.writeText("fresh");
      expect(file.exists).toBe(true);
      expect(await FileSystem.file(`${BACKING}fresh.txt`).text()).toBe("fresh");
      const orphan = FileSystem.file(documentUri("nowhere/fresh.txt"));
      expect((await rejection(orphan.writeText("x"))).code).toBe("notFound");
    });

    it("opens handles for reading, writing, and appending", async () => {
      const file = tree.createFile("handle.bin");
      await file.writeText("abcdef");
      const reader = file.open("read");

      try {
        reader.seek(2);
        expect(String.fromCharCode(...new Uint8Array(reader.readBytes(2)))).toBe("cd");
        expect(reader.getSize()).toBe(6);
      } finally {
        reader.close();
      }

      const appender = file.open("append");

      try {
        appender.writeBytes(new Uint8Array([103]).buffer);
      } finally {
        appender.close();
      }

      expect(await file.text()).toBe("abcdefg");
    });

    it("truncates SAF tree and bare document handles without creating missing files", async () => {
      const uri = documentUri("truncate.txt");
      const bareUri = `content://${AUTHORITY}/document/${encodeURIComponent("root/truncate.txt")}`;
      const seeded = backing.createFile("truncate.txt");

      for (const file of [FileSystem.file(uri), FileSystem.file(bareUri)]) {
        await seeded.writeText("original contents");
        const handle = file.open("truncate");

        try {
          expect(handle.mode).toBe("truncate");
          expect(handle.getOffset()).toBe(0);
          expect(handle.getSize()).toBe(0);
          expect(() => handle.readBytes(1)).toThrow(/\bpermissionDenied:/);
          handle.writeBytes(new Uint8Array([104, 105]).buffer);
        } finally {
          handle.close();
        }

        expect(await file.text()).toBe("hi");
        expect(await seeded.text()).toBe("hi");
      }

      const missing = FileSystem.file(documentUri("truncate-missing.txt"));
      expect(thrown(() => missing.open("truncate")).code).toBe("notFound");
      expect(FileSystem.file(`${BACKING}truncate-missing.txt`).exists).toBe(false);
    });

    it("surfaces provider refusals as permissionDenied", async () => {
      const seeded = backing.createFile("readonly-locked.txt");
      await seeded.writeText("locked");
      const file = FileSystem.file(documentUri("readonly-locked.txt"));
      expect(await file.text()).toBe("locked");
      expect((await rejection(file.writeText("x"))).code).toBe("permissionDenied");
      expect(thrown(() => file.open("truncate")).code).toBe("permissionDenied");
      expect(await seeded.text()).toBe("locked");
      expect((await rejection(file.remove())).code).toBe("permissionDenied");
      expect((await rejection(file.rename("free.txt"))).code).toBe("permissionDenied");
    });

    it("reports a refused append mode on an existing document as permissionDenied, through the tree and a bare URI", async () => {
      // Google Drive refuses `wa` with FileNotFoundException("Unsupported mode: wa") although
      // the document exists. An exported or open-mode pick is a bare document URI.
      const seeded = backing.createFile("unsupportedmode-drive.txt");
      await seeded.writeText("kept");
      const inTree = FileSystem.file(documentUri("unsupportedmode-drive.txt"));

      const bare = FileSystem.file(
        `content://${AUTHORITY}/document/${encodeURIComponent("root/unsupportedmode-drive.txt")}`,
      );

      for (const file of [inTree, bare]) {
        expect((await rejection(file.writeText("more", { append: true }))).code).toBe(
          "permissionDenied",
        );
        expect(thrown(() => file.open("append")).code).toBe("permissionDenied");
        expect(thrown(() => file.open("readwrite")).code).toBe("permissionDenied");
        expect(await file.text()).toBe("kept");
        expect(file.exists).toBe(true);
      }

      const missingBare = FileSystem.file(
        `content://${AUTHORITY}/document/${encodeURIComponent("root/unsupportedmode-gone.txt")}`,
      );

      expect((await rejection(missingBare.writeText("x", { append: true }))).code).toBe("notFound");
      expect(thrown(() => missingBare.open("append")).code).toBe("notFound");
    });
  });

  describe("removal and relocation", () => {
    it("removes a bare document URI through the documents contract, as an exported or open-mode file is", async () => {
      // `ContentResolver.delete` is refused by a DocumentsProvider; a non-tree
      // `/document/<id>` URI resolves to the generic content backend, which must
      // delete through `DocumentsContract.deleteDocument` instead (regression from
      // the AP-21 export live run, September 21, 2026).
      const seeded = backing.createFile("bare-remove.txt");
      await seeded.writeText("remove me through the provider\n");

      const bare = FileSystem.file(
        `content://${AUTHORITY}/document/${encodeURIComponent("root/bare-remove.txt")}`,
      );

      expect(bare.exists).toBe(true);
      expect(await bare.text()).toBe("remove me through the provider\n");
      await bare.remove();
      expect(bare.exists).toBe(false);
      expect(seeded.exists).toBe(false);
      expect((await rejection(bare.remove())).code).toBe("notFound");
      await bare.remove({ idempotent: true });
    });

    it("copies multiple chunks into a provider without requiring append support", async () => {
      const source = backing.createDirectory("source");
      const payload = source.createFile("noappend-data.bin");
      const bytes = new Uint8Array(256 * 1024 + 13);

      for (let index = 0; index < bytes.length; index++) {
        bytes[index] = index % 251;
      }

      await payload.writeBytes(bytes.buffer);
      source.createFile("noappend-empty.bin");
      const destination = tree.createDirectory("destination");
      await source.copy(destination);
      const copied = FileSystem.file(documentUri("destination/source/noappend-data.bin"));
      expect(await copied.hash("sha256")).toBe(await payload.hash("sha256"));
      const empty = FileSystem.file(documentUri("destination/source/noappend-empty.bin"));
      expect(empty.size).toBe(0);
      await payload.writeText("short");
      await payload.copy(copied, { overwrite: true });
      expect(await copied.text()).toBe("short");
    });

    it("removes files and whole directories", async () => {
      const file = tree.createFile("gone.txt");
      await file.remove();
      expect(file.exists).toBe(false);
      expect((await rejection(file.remove())).code).toBe("notFound");
      await file.remove({ idempotent: true });

      const sub = tree.createDirectory("tree");
      sub.createFile("one.txt");
      sub.createDirectory("two").createFile("three.txt");
      await sub.remove();
      expect(sub.exists).toBe(false);
      expect(FileSystem.directory(`${BACKING}tree/`).exists).toBe(false);
    });

    it("renames within the tree and updates the URI", async () => {
      const file = tree.createFile("before.txt");
      await file.writeText("x");
      await file.rename("after.txt");
      expect(file.uri).toBe(documentUri("after.txt"));
      expect(file.basename).toBe("after.txt");
      expect(await file.text()).toBe("x");
      expect(FileSystem.file(`${BACKING}before.txt`).exists).toBe(false);
      tree.createFile("taken.txt");
      expect((await rejection(file.rename("taken.txt"))).code).toBe("alreadyExists");
      expect((await rejection(tree.rename("other"))).code).toBe("permissionDenied");
    });

    it("moves and copies across the file:// boundary", async () => {
      const source = FileSystem.file(`${FileSystem.cacheDirectory}saf-source.txt`);
      await source.writeText("payload");
      await source.copy(tree);
      const copied = FileSystem.file(documentUri("saf-source.txt"));
      expect(await copied.text()).toBe("payload");

      const destination = FileSystem.file(`${FileSystem.cacheDirectory}saf-moved.txt`);
      await destination.remove({ idempotent: true });
      await copied.move(destination);
      expect(copied.uri).toBe(destination.uri);
      expect(await destination.text()).toBe("payload");
      expect(FileSystem.file(documentUri("saf-source.txt")).exists).toBe(false);
      await source.remove();
      await destination.remove();
    });

    it("moves a document into a subdirectory of the tree", async () => {
      const file = tree.createFile("movable.txt");
      await file.writeText("m");
      const sub = tree.createDirectory("target");
      await file.move(sub);
      expect(file.uri).toBe(documentUri("target/movable.txt"));
      expect(await file.text()).toBe("m");
      expect((await tree.list()).map((child) => child.basename)).toEqual(["target"]);
    });

    it("rejects moving a file beside it onto a folder: alreadyExists, or isADirectory with overwrite", async () => {
      const file = tree.createFile("a.txt");
      await file.writeText("alpha");
      // The File object predates the folder that now occupies its name.
      const asFile = FileSystem.file(documentUri("taken"));
      backing.createDirectory("taken");
      expect((await rejection(file.move(asFile))).code).toBe("alreadyExists");
      expect((await rejection(file.move(asFile, { overwrite: true }))).code).toBe("isADirectory");
      expect(file.uri).toBe(documentUri("a.txt"));
      expect(await file.text()).toBe("alpha");
      expect(FileSystem.directory(documentUri("taken")).exists).toBe(true);
    });

    it("copies a directory tree into the granted tree", async () => {
      const source = FileSystem.directory(`${FileSystem.cacheDirectory}saf-copy-src/`);
      await source.remove({ idempotent: true });
      source.create();
      await source.createFile("a.txt").writeText("a");
      await source.createDirectory("inner").createFile("b.txt").writeText("b");
      await source.copy(tree);
      const copied = FileSystem.directory(documentUri("saf-copy-src"));
      expect(copied.exists).toBe(true);
      expect(await FileSystem.file(documentUri("saf-copy-src/inner/b.txt")).text()).toBe("b");
      await source.remove();
    });
  });

  describe("unsupported", () => {
    it("cannot be watched", () => {
      expect(thrown(() => tree.watch(() => {})).code).toBe("unsupportedScheme");
    });
  });
});
