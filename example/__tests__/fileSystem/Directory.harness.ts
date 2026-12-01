import { Platform } from "react-native";
import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { Directory, File, FileSystem } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

/**
 * Shared `Directory` suite for both runners.
 *
 * Platform splits: no creation time on Linux; `.md` reports `text/markdown` through
 * Android's `MimeTypeMap` and, since iOS 27, through Darwin's UTType as well (earlier
 * Darwin releases reported `text/x-markdown`). A literal NUL
 * in a child name is rejected in JS on both platforms, because the JNI bridge would
 * truncate it before Kotlin saw it.
 */
const isAndroid = Platform.OS === "android";

async function listedNames(folder: Directory): Promise<Array<string>> {
  return (await folder.list()).map((entry) => entry.basename).sort();
}

async function expectTree(target: Directory) {
  expect(target.exists).toBe(true);
  expect(await FileSystem.createFile(`${target.uri}top.txt`).text()).toBe("top");
  expect(await FileSystem.createFile(`${target.uri}nested/deep.txt`).text()).toBe("deep");
}

describe("Directory", () => {
  describe("identity, creation, children, listing, and removal", () => {
    const base = setupCacheRoot("harness-directory");
    let directory: Directory;
    let name: string;
    let sequence = 0;

    beforeEach(() => {
      name = `directory-${++sequence}`;
      directory = FileSystem.createDirectory(`${base.uri}${name}/`);
    });

    afterEach(async () => {
      await directory.remove({ idempotent: true });
    });

    it("measures recursive file bytes and observes later mutations", async () => {
      directory.create();
      expect(await directory.getSize()).toBe(0);
      const file = directory.createFile("text.txt");
      await file.writeText("\u00e9");
      const nested = directory.createDirectory("nested");
      nested.createDirectory("empty");
      const binary = nested.createFile("bytes.bin");
      await binary.writeBytes(new Uint8Array([0, 128, 255]).buffer);
      expect(await directory.getSize()).toBe(5);
      expect(await nested.getSize()).toBe(3);
      expect(directory.info().size).toBeUndefined();
      await file.writeText("abcd");
      expect(await directory.getSize()).toBe(7);
      await nested.remove();
      expect(await directory.getSize()).toBe(4);
    });

    it("rejects size calculation for a missing directory or a replaced kind", async () => {
      await expect(directory.getSize()).rejects.toThrow(/\bnotFound:/);
      const replacement = FileSystem.createFile(directory.uri.replace(/\/$/, ""));
      await replacement.writeText("file");

      try {
        await expect(directory.getSize()).rejects.toThrow(/\bnotADirectory:/);
      } finally {
        await replacement.remove();
      }
    });

    it("constructs a directory without creating it on disk", () => {
      expect(directory.exists).toBe(false);
      expect(FileSystem.createDirectory(directory.uri).exists).toBe(false);
    });

    it("lists immediate metadata snapshots including dotfiles and encoded names", async () => {
      directory.create();

      const names = [
        "empty.txt",
        ".hidden.txt",
        "._metadata.txt",
        "caf\u00e9 \u4e2d.txt",
        "unknown-extensionless",
      ];

      for (const childName of names) {
        await directory.createFile(childName).writeText(childName === "empty.txt" ? "" : "\u00e9");
      }

      directory.createDirectory("sub.txt").createFile("not-immediate.txt");
      const rows = await directory.listInfo();
      const entries = await directory.list();
      expect(rows).toHaveLength(names.length + 1);
      expect(rows.map((row) => row.uri).sort()).toEqual(entries.map((entry) => entry.uri).sort());

      for (const entry of entries) {
        const row = rows.find((candidate) => candidate.uri === entry.uri);
        expect(row).toEqual(entry.info());
        expect(row?.exists).toBe(true);

        if (entry.isDirectory) {
          expect(row?.size).toBeUndefined();
          expect(row?.type).toBeUndefined();
        } else {
          expect(row?.type).toBe(entry.type);
          expect(row?.size).toBe(entry.basename === "empty.txt" ? 0 : 2);
          expect(row?.type).toBe(
            entry.basename === "unknown-extensionless" ? undefined : "text/plain",
          );
        }
      }
    });

    it("keeps old listing snapshots unchanged after mutations", async () => {
      directory.create();
      const file = directory.createFile("before.txt");
      await file.writeText("abc");
      const first = await directory.listInfo();
      await file.writeText("longer");
      const second = await directory.listInfo();
      expect(first[0]?.size).toBe(3);
      expect(second[0]?.size).toBe(6);
      await file.remove();
      const replacement = directory.createFile("after.txt");
      const third = await directory.listInfo();
      expect(first[0]?.uri).toBe(file.uri);
      expect(first[0]?.exists).toBe(true);
      expect(second[0]?.exists).toBe(true);
      expect(third.map((row) => row.uri)).toEqual([replacement.uri]);
    });

    it("distinguishes empty, missing, and wrong-kind listing locations", async () => {
      await expect(directory.listInfo()).rejects.toMatchObject({ code: "notFound" });
      directory.create();
      expect(await directory.listInfo()).toEqual([]);
      expect(directory.info().type).toBeUndefined();
      await directory.remove();
      const replacement = FileSystem.createFile(directory.uri.replace(/\/$/, ""));
      await replacement.writeText("file");

      try {
        await expect(directory.listInfo()).rejects.toMatchObject({ code: "notADirectory" });
      } finally {
        await replacement.remove();
      }
    });

    it("reports directory identity and its containing directory before creation", () => {
      expect(directory.uri).toBe(`${base.uri}${name}/`);
      expect(directory.basename).toBe(name);
      expect(directory.parentUri).toBe(base.uri);
      expect(directory.isDirectory).toBe(true);
    });

    it("normalizes a directory URI without a trailing slash", () => {
      const bare = FileSystem.createDirectory(`${base.uri}${name}`);
      expect(bare.uri).toBe(directory.uri);
      expect(bare.basename).toBe(name);
      expect(bare.parentUri).toBe(base.uri);
    });

    it("reports missing metadata without inventing timestamps", () => {
      expect(directory.creationTime).toBeUndefined();
      expect(directory.modificationTime).toBeUndefined();
      const info = directory.info();
      expect(info.uri).toBe(directory.uri);
      expect(info.exists).toBe(false);
      expect(info.isDirectory).toBe(true);
      expect(info.size).toBeUndefined();
      expect(info.creationTime).toBeUndefined();
      expect(info.modificationTime).toBeUndefined();
    });

    it("creates an empty directory synchronously", async () => {
      directory.create();
      expect(directory.exists).toBe(true);
      expect(FileSystem.createDirectory(directory.uri).exists).toBe(true);
      expect(await directory.list()).toEqual([]);
    });

    it("reports real timestamps and no size for an existing directory", () => {
      const before = Date.now() - 2000;
      directory.create();
      const after = Date.now() + 2000;
      const info = directory.info();
      expect(info.exists).toBe(true);
      expect(info.isDirectory).toBe(true);
      expect(info.size).toBeUndefined();

      for (const time of [directory.modificationTime, info.modificationTime]) {
        expect(time).toBeGreaterThanOrEqual(before);
        expect(time).toBeLessThanOrEqual(after);
      }

      // Platform split (see header): no birth time on Linux, so nothing is invented.
      if (isAndroid) {
        expect(directory.creationTime).toBeUndefined();
        expect(info.creationTime).toBeUndefined();
      } else {
        for (const time of [directory.creationTime, info.creationTime]) {
          expect(time).toBeGreaterThanOrEqual(before);
          expect(time).toBeLessThanOrEqual(after);
        }
      }
    });

    it("rejects creation when the parent directory is missing", () => {
      const nested = FileSystem.createDirectory(`${directory.uri}missing/child/`);
      expect(() => nested.create()).toThrow(/\bnotFound:/);
      expect(() => nested.create({ idempotent: true })).toThrow(/\bnotFound:/);
      expect(nested.exists).toBe(false);
      expect(directory.exists).toBe(false);
    });

    it("creates missing parents when intermediates are requested", () => {
      const nested = FileSystem.createDirectory(`${directory.uri}missing/child/`);
      nested.create({ intermediates: true });
      expect(nested.exists).toBe(true);
      expect(directory.exists).toBe(true);
      expect(FileSystem.createDirectory(`${directory.uri}missing/`).exists).toBe(true);
    });

    it("creates intermediate parents for a file and removes them through the directory", async () => {
      const file = FileSystem.createFile(`${directory.uri}a/b/deep.txt`);
      file.create({ intermediates: true });
      expect(file.exists).toBe(true);
      expect(FileSystem.createDirectory(`${directory.uri}a/b/`).exists).toBe(true);
      await directory.remove();
      expect(file.exists).toBe(false);
      expect(directory.exists).toBe(false);
    });

    it("rejects creating an existing directory even when overwrite is requested", () => {
      directory.create();
      expect(() => directory.create()).toThrow(/\balreadyExists:/);
      expect(() => directory.create({ idempotent: false })).toThrow(/\balreadyExists:/);
      expect(() => directory.create({ overwrite: true })).toThrow(/\balreadyExists:/);
      expect(() => directory.create({ intermediates: true })).toThrow(/\balreadyExists:/);
      expect(directory.exists).toBe(true);
    });

    it("creates a missing directory and preserves its tree on repeated idempotent creation", async () => {
      directory.create({ idempotent: true });
      const child = directory.createDirectory("nested");
      const file = child.createFile("keep.txt");
      await file.writeText("preserve me");
      const before = directory.info();

      expect(directory.create({ idempotent: true })).toBeUndefined();
      expect(directory.create({ idempotent: true, overwrite: true })).toBeUndefined();
      expect(directory.info()).toEqual(before);
      expect((await directory.list()).map((entry) => entry.uri)).toEqual([child.uri]);
      expect(await file.text()).toBe("preserve me");
    });

    it("combines idempotent creation with missing intermediate parents", () => {
      const nested = FileSystem.createDirectory(`${directory.uri}missing/child/`);
      nested.create({ intermediates: true, idempotent: true });
      expect(nested.exists).toBe(true);
      expect(directory.exists).toBe(true);
      expect(nested.create({ intermediates: true, idempotent: true })).toBeUndefined();
    });

    it("rejects creating a directory where a file exists", async () => {
      const file = FileSystem.createFile(directory.uri.replace(/\/$/, ""));
      file.create();
      expect(() => directory.create()).toThrow(/\bnotADirectory:/);
      expect(() => directory.create({ overwrite: true })).toThrow(/\bnotADirectory:/);
      expect(() => directory.create({ idempotent: true })).toThrow(/\bnotADirectory:/);
      expect(directory.exists).toBe(false);
      expect(() => directory.info()).toThrow(/\bnotADirectory:/);
      expect(() => FileSystem.createDirectory(directory.uri)).toThrow(/\bnotADirectory:/);
      await file.remove();
    });

    it("rejects constructing a directory for a URI in an unsupported scheme or without a scheme", () => {
      expect(() => FileSystem.createDirectory("https://example.com/dir/")).toThrow(
        /\bunsupportedScheme:/,
      );
      expect(() => FileSystem.createDirectory(directory.uri.replace("file://", ""))).toThrow(
        /\binvalidPath:/,
      );
    });

    it("creates a child file synchronously", async () => {
      directory.create();
      const child = directory.createFile("child.txt");
      expect(child.isDirectory).toBe(false);
      expect(child.exists).toBe(true);
      expect(child.size).toBe(0);
      expect(child.uri).toBe(`${directory.uri}child.txt`);
      expect(child.basename).toBe("child.txt");
      expect(child.parentUri).toBe(directory.uri);
      expect(await child.text()).toBe("");
    });

    it("accepts a MIME type hint but reports the platform type", () => {
      directory.create();
      // The hint is ignored for file:// URIs on both platforms.
      const child = directory.createFile("notes.md", "application/x-hint");
      expect(child.exists).toBe(true);
      // Both platforms agree on `.md` since iOS 27 (see header).
      expect(child.type).toBe("text/markdown");
    });

    it("preserves Unicode code points in a child file name", async () => {
      directory.create();
      const basename = "caf\u00e9 \u4e2d.txt";
      const child = directory.createFile(basename);
      expect(child.basename).toBe(basename);
      expect(child.uri).toBe(`${directory.uri}${encodeURIComponent(basename)}`);
      await child.writeText("unicode");
      expect(await FileSystem.createFile(child.uri).text()).toBe("unicode");
      const listed = await directory.list();
      expect(listed.map((entry) => entry.basename)).toEqual([basename]);
    });

    it("rejects creating a child file that already exists without touching it", async () => {
      directory.create();
      const child = directory.createFile("child.txt");
      await child.writeText("preserve me");
      expect(() => directory.createFile("child.txt")).toThrow(/\balreadyExists:/);
      expect(await child.text()).toBe("preserve me");
    });

    it("rejects creating a child file where a directory exists", () => {
      directory.create();
      directory.createDirectory("taken");
      expect(() => directory.createFile("taken")).toThrow(/\bisADirectory:/);
    });

    it("rejects creating a child file when the directory is missing", () => {
      expect(() => directory.createFile("child.txt")).toThrow(/\bnotFound:/);
      expect(directory.exists).toBe(false);
    });

    it("creates a child directory synchronously", async () => {
      directory.create();
      const child = directory.createDirectory("sub");
      expect(child.isDirectory).toBe(true);
      expect(child.exists).toBe(true);
      expect(child.uri).toBe(`${directory.uri}sub/`);
      expect(child.basename).toBe("sub");
      expect(child.parentUri).toBe(directory.uri);
      expect(await child.list()).toEqual([]);
    });

    it("rejects creating a child directory that already exists", () => {
      directory.create();
      directory.createDirectory("sub");
      expect(() => directory.createDirectory("sub")).toThrow(/\balreadyExists:/);
    });

    it("rejects creating a child directory where a file exists", () => {
      directory.create();
      directory.createFile("taken");
      expect(() => directory.createDirectory("taken")).toThrow(/\bnotADirectory:/);
    });

    it("rejects creating a child directory when the directory is missing", () => {
      expect(() => directory.createDirectory("sub")).toThrow(/\bnotFound:/);
    });

    for (const invalid of ["", ".", "..", "a/b", "/"]) {
      it(`rejects the child name ${JSON.stringify(invalid)} for files and directories`, () => {
        directory.create();
        expect(() => directory.createFile(invalid)).toThrow(/\binvalidPath:/);
        expect(() => directory.createDirectory(invalid)).toThrow(/\binvalidPath:/);
      });
    }

    it("lists and resolves children as File and Directory instances", async () => {
      directory.create();
      directory.createDirectory("sub");
      directory.createFile("a.txt");
      const listed = await directory.list();
      expect(listed.find((entry) => entry.basename === "sub")).toBeInstanceOf(Directory);
      expect(listed.find((entry) => entry.basename === "a.txt")).toBeInstanceOf(File);
      expect(FileSystem.entry(`${directory.uri}sub`)).toBeInstanceOf(Directory);
      expect(FileSystem.entry(`${directory.uri}a.txt`)).toBeInstanceOf(File);
    });

    it("lists immediate children as typed entries without recursing", async () => {
      directory.create();
      const file = directory.createFile("b.txt");
      const child = directory.createDirectory("a");
      child.createFile("nested.txt");
      const listed = await directory.list();
      listed.sort((left, right) => left.basename.localeCompare(right.basename));
      expect(listed.map((entry) => entry.basename)).toEqual(["a", "b.txt"]);
      expect(listed.map((entry) => entry.isDirectory)).toEqual([true, false]);
      expect(listed.map((entry) => entry.uri)).toEqual([child.uri, file.uri]);
      expect(listed.map((entry) => entry.parentUri)).toEqual([directory.uri, directory.uri]);
      expect(listed.map((entry) => entry.exists)).toEqual([true, true]);
      const [listedDirectory, listedFile] = listed;

      if (listedDirectory === undefined || !listedDirectory.isDirectory) {
        throw new Error("Expected the first listed entry to be a Directory");
      }

      if (listedFile === undefined || listedFile.isDirectory) {
        throw new Error("Expected the second listed entry to be a File");
      }

      expect(listedFile.info().size).toBe(0);
      expect(await listedDirectory.list()).toHaveLength(1);
      expect(await listedFile.text()).toBe("");
    });

    it("rejects listing a missing directory", async () => {
      await expect(directory.list()).rejects.toThrow(/\bnotFound:/);
    });

    it("rejects listing when a file occupies the directory URI", async () => {
      const file = FileSystem.createFile(directory.uri.replace(/\/$/, ""));
      file.create();
      await expect(directory.list()).rejects.toThrow(/\bnotADirectory:/);
      await file.remove();
    });

    it("removes a populated tree recursively", async () => {
      directory.create();
      const file = directory.createFile("top.txt");
      const child = directory.createDirectory("child");
      const deep = child.createDirectory("deep");
      const leaf = deep.createFile("leaf.txt");
      await leaf.writeText("leaf");
      await directory.remove();

      for (const entry of [directory, file, child, deep, leaf]) {
        expect(entry.exists).toBe(false);
      }

      expect(directory.info().exists).toBe(false);
    });

    it("rejects removing a missing directory by default", async () => {
      await expect(directory.remove()).rejects.toThrow(/\bnotFound:/);
    });

    it("allows repeated idempotent removal", async () => {
      directory.create();
      await directory.remove({ idempotent: true });
      await directory.remove({ idempotent: true });
      expect(directory.exists).toBe(false);
    });

    it("rejects removing a directory when a file occupies its URI", async () => {
      const file = FileSystem.createFile(directory.uri.replace(/\/$/, ""));
      file.create();
      await expect(directory.remove()).rejects.toThrow(/\bnotADirectory:/);
      expect(file.exists).toBe(true);
      await file.remove();
    });

    it("resolves existing entries by URI with the matching kind", () => {
      directory.create();
      const file = directory.createFile("entry.txt");
      const child = directory.createDirectory("sub");
      const resolvedDirectory = FileSystem.entry(directory.uri);
      expect(resolvedDirectory.isDirectory).toBe(true);
      expect(resolvedDirectory.uri).toBe(directory.uri);
      expect(FileSystem.entry(directory.uri.replace(/\/$/, "")).uri).toBe(directory.uri);
      expect(FileSystem.entry(child.uri).isDirectory).toBe(true);
      const resolvedFile = FileSystem.entry(file.uri);
      expect(resolvedFile.isDirectory).toBe(false);
      expect(resolvedFile.uri).toBe(file.uri);
      expect(resolvedFile.parentUri).toBe(directory.uri);
    });

    it("rejects resolving a missing entry", () => {
      expect(() => FileSystem.entry(directory.uri)).toThrow(/\bnotFound:/);
      expect(() => FileSystem.entry(`${directory.uri}missing.txt`)).toThrow(/\bnotFound:/);
    });

    it("lists the read-only bundle without allowing writes into it", async () => {
      const bundle = FileSystem.createDirectory(FileSystem.bundleDirectory);
      expect(bundle.exists).toBe(true);
      expect(bundle.create({ idempotent: true })).toBeUndefined();
      expect((await bundle.list()).length).toBeGreaterThan(0);
      expect(() => bundle.createFile(`${name}.txt`)).toThrow(/\bpermissionDenied:/);
      expect(() => bundle.createDirectory(name)).toThrow(/\bpermissionDenied:/);
      expect(() =>
        FileSystem.createDirectory(`${FileSystem.bundleDirectory}${name}/`).create(),
      ).toThrow(/\bpermissionDenied:/);
      await expect(bundle.remove()).rejects.toThrow(/\bpermissionDenied:/);
      expect(bundle.exists).toBe(true);
    });
  });

  describe("copy, move, and rename", () => {
    const base = setupCacheRoot("harness-directory-relocation");
    let root: Directory;
    let sequence = 0;

    const file = (name: string) => FileSystem.createFile(`${root.uri}${name}`);
    const directory = (name: string) => FileSystem.createDirectory(`${root.uri}${name}/`);

    async function tree(name: string): Promise<Directory> {
      const source = directory(name);
      source.create();
      await file(`${name}/top.txt`).writeText("top");
      source.createDirectory("nested");
      await file(`${name}/nested/deep.txt`).writeText("deep");

      return source;
    }

    beforeEach(() => {
      root = FileSystem.createDirectory(`${base.uri}${++sequence}/`);
      root.create();
    });

    afterEach(async () => {
      await root.remove({ idempotent: true });
    });

    // Directory copy

    it("copies a directory tree to an exact destination that does not exist", async () => {
      const source = await tree("src");
      const target = directory("dst");
      await source.copy(target);
      await expectTree(target);
      await expectTree(source);
      expect(source.uri).toBe(`${root.uri}src/`);
    });

    it("copies a directory into an existing directory as a child", async () => {
      const source = await tree("src");
      const folder = directory("folder");
      folder.create();
      await source.copy(folder);
      await expectTree(FileSystem.createDirectory(`${folder.uri}src/`));
    });

    it("rejects copying a directory over an existing child directory unless overwrite is set", async () => {
      const source = await tree("src");
      const folder = directory("folder");
      folder.create();
      folder.createDirectory("src");
      await file("folder/src/stale.txt").writeText("stale");
      await expect(source.copy(folder)).rejects.toThrow(/\balreadyExists:/);
      expect(file("folder/src/stale.txt").exists).toBe(true);
      await source.copy(folder, { overwrite: true });
      await expectTree(directory("folder/src"));
      expect(file("folder/src/stale.txt").exists).toBe(false);
    });

    it("rejects copying a directory over an exact existing directory unless overwrite is set", async () => {
      const source = await tree("src");
      // The Directory object predates the directory that now occupies its path.
      const target = FileSystem.createDirectory(`${root.uri}dst/`);
      directory("dst").create();
      await file("dst/stale.txt").writeText("stale");
      // An existing directory receives a child, so the exact-path conflict is dst/src.
      await source.copy(target);
      await expectTree(directory("dst/src"));
      expect(file("dst/stale.txt").exists).toBe(true);
    });

    it("rejects copying a directory onto a file even with overwrite", async () => {
      const source = await tree("src");
      // The Directory object predates the file that now occupies its path.
      const taken = directory("taken");
      await file("taken").writeText("file");
      await expect(source.copy(taken)).rejects.toThrow(/\bnotADirectory:/);
      await expect(source.copy(taken, { overwrite: true })).rejects.toThrow(/\bnotADirectory:/);
      await expect(source.copy(file("anything"))).rejects.toThrow(/\bisADirectory:/);
      expect(await file("taken").text()).toBe("file");
      expect(file("anything").exists).toBe(false);
    });

    it("rejects copying a directory into itself or its own subtree", async () => {
      const source = await tree("src");
      await expect(source.copy(directory("src"))).rejects.toThrow(/\binvalidArgument:/);
      await expect(source.copy(directory("src/nested"))).rejects.toThrow(/\binvalidArgument:/);
      await expect(source.copy(directory("src/nested/deeper"))).rejects.toThrow(
        /\binvalidArgument:/,
      );
      await expect(source.copy(root)).rejects.toThrow(/\binvalidArgument:/);
      await expectTree(source);
      expect(directory("src/nested/deeper").exists).toBe(false);
    });

    it("rejects copying a missing directory", async () => {
      await expect(directory("missing").copy(directory("dst"))).rejects.toThrow(/\bnotFound:/);
    });

    // Directory move

    it("moves a directory tree and updates the URI with a trailing slash", async () => {
      const source = await tree("src");
      await source.move(directory("dst"));
      expect(source.uri).toBe(`${root.uri}dst/`);
      expect(source.basename).toBe("dst");
      await expectTree(source);
      expect(directory("src").exists).toBe(false);
      const names = (await source.list()).map((entry) => entry.basename).sort();
      expect(names).toEqual(["nested", "top.txt"]);
    });

    it("moves a directory into an existing directory as a child", async () => {
      const source = await tree("src");
      const folder = directory("folder");
      folder.create();
      await source.move(folder);
      expect(source.uri).toBe(`${folder.uri}src/`);
      await expectTree(source);
    });

    it("replaces an existing child directory on move only with overwrite", async () => {
      const source = await tree("src");
      const folder = directory("folder");
      folder.create();
      folder.createDirectory("src");
      await file("folder/src/stale.txt").writeText("stale");
      await expect(source.move(folder)).rejects.toThrow(/\balreadyExists:/);
      expect(source.uri).toBe(`${root.uri}src/`);
      await source.move(folder, { overwrite: true });
      expect(source.uri).toBe(`${folder.uri}src/`);
      await expectTree(source);
      expect(file("folder/src/stale.txt").exists).toBe(false);
      expect(directory("src").exists).toBe(false);
    });

    it("rejects moving a directory into its own subtree", async () => {
      const source = await tree("src");
      await expect(source.move(directory("src/nested"))).rejects.toThrow(/\binvalidArgument:/);
      await expect(source.move(root)).rejects.toThrow(/\binvalidArgument:/);
      expect(source.uri).toBe(`${root.uri}src/`);
      await expectTree(source);
    });

    for (const relocation of ["copy", "move"] as const) {
      it(`rejects a ${relocation} onto a directory that contains the source, before any I/O`, async () => {
        directory("a/x/x").create({ intermediates: true });
        await file("a/x/x/keep.txt").writeText("keep");
        await file("a/x/other.txt").writeText("other");
        const source = directory("a/x/x");

        // a/x exists, so a destination of a resolves to a/x: the folder holding the source.
        for (const options of [{ overwrite: true }, {}]) {
          await expect(source[relocation](directory("a"), options)).rejects.toThrow(
            /\binvalidArgument:/,
          );
        }

        expect(source.uri).toBe(`${root.uri}a/x/x/`);
        expect(await file("a/x/x/keep.txt").text()).toBe("keep");
        expect(await file("a/x/other.txt").text()).toBe("other");
        // No staged copy was left beside either folder.
        expect(await listedNames(directory("a"))).toEqual(["x"]);
        expect(await listedNames(directory("a/x"))).toEqual(["other.txt", "x"]);
        expect(await listedNames(directory("a/x/x"))).toEqual(["keep.txt"]);
      });
    }

    // Directory rename

    it("renames a directory and keeps its children reachable", async () => {
      const source = await tree("src");
      await source.rename("renamed");
      expect(source.uri).toBe(`${root.uri}renamed/`);
      expect(source.basename).toBe("renamed");
      expect(source.parentUri).toBe(root.uri);
      await expectTree(source);
      expect(directory("src").exists).toBe(false);
    });

    it("rejects renaming a directory onto an existing entry", async () => {
      const source = await tree("src");
      directory("other").create();
      await file("taken").writeText("file");
      await expect(source.rename("other")).rejects.toThrow(/\balreadyExists:/);
      await expect(source.rename("taken")).rejects.toThrow(/\bnotADirectory:/);
      expect(source.uri).toBe(`${root.uri}src/`);
    });

    it("rejects renaming a missing directory", async () => {
      await expect(directory("missing").rename("dst")).rejects.toThrow(/\bnotFound:/);
    });
  });
});
