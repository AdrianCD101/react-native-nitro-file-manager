import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File, FileHandle, FileOpenMode } from "react-native-nitro-file-manager";

import { byUri, setupCacheRoot } from "../harnessSupport";

// example/android/app/src/main/assets/harness/, written without trailing newlines.
const HELLO_URI = "asset:///harness/hello.txt";

// PNG assets are packaged without compression, so descriptor metadata has their length.
const UNCOMPRESSED_URI = "asset:///gallery-asset-fixture.png";

const UNCOMPRESSED_SIZE = 120;

const HELLO_TEXT = "Hello from the app bundle.";

const HELLO_BASE64 = "SGVsbG8gZnJvbSB0aGUgYXBwIGJ1bmRsZS4=";

const HELLO_SHA256 = "1ee1e615be2132c1244b975033b594bd087805b4a2fa9a45c279ddf0804a6718";

const DEEP_SHA256 = "74611c1d6455b534323a21f8133a6f43dc3a8188e7b946f96dcc28dde932fcb2";

/** The assets are ASCII, so a byte-per-character decode is exact and needs no TextDecoder. */
function ascii(buffer: ArrayBuffer): string {
  return String.fromCharCode(...new Uint8Array(buffer));
}

/**
 * Android-only backends. The `asset://` scheme is the Android bundle: read-only by
 * construction, backed by `AssetManager`, with no timestamps. Empty directories do
 * not survive APK packaging, so every directory here has at least one child.
 * The `content://` scheme addresses single documents through `ContentResolver`; the
 * example app's `HarnessContentProvider` serves `cacheDir/harness-content/` so the
 * same bytes are reachable through both schemes.
 */
describe("asset:// backend", () => {
  it("measures bundled directories through the same directory API", async () => {
    expect(await FileSystem.directory("asset:///harness/nested/").getSize()).toBe(4);
    expect(await FileSystem.directory("asset:///harness/").getSize()).toBe(30);
  });

  describe("files", () => {
    it("resolves compressed asset identity with unavailable size and timestamps", () => {
      const file = FileSystem.file(HELLO_URI);
      expect(file.uri).toBe(HELLO_URI);
      expect(file.basename).toBe("hello.txt");
      expect(file.parentUri).toBe("asset:///harness/");
      expect(file.isDirectory).toBe(false);
      expect(file.type).toBe("text/plain");
      expect(file.exists).toBe(true);
      expect(file.size).toBeUndefined();
      expect(file.modificationTime).toBeUndefined();
      expect(file.info()).toEqual({
        uri: HELLO_URI,
        basename: "hello.txt",
        exists: true,
        isDirectory: false,
        size: undefined,
        type: "text/plain",
        modificationTime: undefined,
      });
    });

    it("reports descriptor lengths for uncompressed assets", () => {
      const file = FileSystem.file(UNCOMPRESSED_URI);
      expect(file.exists).toBe(true);
      expect(file.size).toBe(UNCOMPRESSED_SIZE);
      expect(file.info()).toMatchObject({ exists: true, size: UNCOMPRESSED_SIZE });
    });

    it("normalizes the URI spelling", () => {
      expect(FileSystem.file("asset:///harness/./nested/../hello.txt").uri).toBe(HELLO_URI);
      expect(FileSystem.file("asset://localhost/harness/hello%2Etxt").uri).toBe(HELLO_URI);
    });

    it("reads text, bytes, base64, and hashes", async () => {
      const file = FileSystem.file(HELLO_URI);
      expect(await file.text()).toBe(HELLO_TEXT);
      expect(ascii(await file.bytes())).toBe(HELLO_TEXT);
      expect(await file.base64()).toBe(HELLO_BASE64);
      expect(await file.hash("sha256")).toBe(HELLO_SHA256);
    });

    it("reports a missing asset as absent and rejects reading it", async () => {
      const missing = FileSystem.file("asset:///harness/missing.txt");
      expect(missing.exists).toBe(false);
      expect(missing.size).toBeUndefined();
      await expect(missing.text()).rejects.toThrow(/\bnotFound:/);
      await expect(missing.hash("md5")).rejects.toThrow(/\bnotFound:/);
    });

    it("rejects constructing a File for an asset directory and vice versa", () => {
      expect(() => FileSystem.file("asset:///harness")).toThrow(/\bisADirectory:/);
      expect(() => FileSystem.directory(`${HELLO_URI}/`)).toThrow(/\bnotADirectory:/);
    });

    it("rejects every write with permissionDenied", async () => {
      const file = FileSystem.file(HELLO_URI);
      expect(() => file.create()).toThrow(/\bpermissionDenied:/);
      expect(() => file.create({ overwrite: true })).toThrow(/\bpermissionDenied:/);
      await expect(file.writeText("x")).rejects.toThrow(/\bpermissionDenied:/);
      await expect(file.writeText("x", { append: true })).rejects.toThrow(/\bpermissionDenied:/);
      await expect(file.writeBytes(new Uint8Array([1]).buffer)).rejects.toThrow(
        /\bpermissionDenied:/,
      );
      await expect(file.writeBase64("AQ==")).rejects.toThrow(/\bpermissionDenied:/);
      await expect(file.remove()).rejects.toThrow(/\bpermissionDenied:/);
      expect(await file.text()).toBe(HELLO_TEXT);
      const missing = FileSystem.file("asset:///harness/new.txt");
      expect(() => missing.create()).toThrow(/\bpermissionDenied:/);
      await expect(missing.writeText("x")).rejects.toThrow(/\bpermissionDenied:/);
      expect(missing.exists).toBe(false);
    });
  });

  describe("directories", () => {
    it("lists asset metadata with the same rows as per-entry info", async () => {
      const directory = FileSystem.directory("asset:///harness/");
      const rows = await directory.listInfo();
      const expected = (await directory.list()).map((entry) => entry.info());

      expect(rows.sort(byUri)).toEqual(expected.sort(byUri));
      expect(rows.every((row) => row.exists)).toBe(true);
      expect(rows.find((row) => row.uri === HELLO_URI)?.type).toBe("text/plain");
      expect(rows.find((row) => row.uri === HELLO_URI)?.size).toBeUndefined();
      expect(rows.find((row) => row.isDirectory)?.type).toBeUndefined();
      expect(rows.every((row) => row.modificationTime === undefined)).toBe(true);
      await expect(
        FileSystem.directory("asset:///harness/missing/").listInfo(),
      ).rejects.toMatchObject({ code: "notFound" });
    });

    it("resolves the bundle root and a nested directory", async () => {
      const root = FileSystem.directory(FileSystem.bundleDirectory);
      expect(root.uri).toBe("asset:///");
      expect(root.exists).toBe(true);
      expect(root.parentUri).toBeUndefined();
      const names = (await root.list()).map((entry) => entry.basename);
      expect(names).toContain("harness");

      const harness = FileSystem.directory("asset:///harness/");
      expect(harness.exists).toBe(true);
      expect(harness.basename).toBe("harness");
      expect(harness.parentUri).toBe("asset:///");
      expect(harness.modificationTime).toBeUndefined();
    });

    it("lists typed children", async () => {
      const harness = FileSystem.directory("asset:///harness/");
      const children = await harness.list();
      const byName = new Map(children.map((entry) => [entry.basename, entry]));
      expect([...byName.keys()].sort()).toEqual(["hello.txt", "nested"]);
      expect(byName.get("hello.txt")?.isDirectory).toBe(false);
      expect(byName.get("hello.txt")?.uri).toBe(HELLO_URI);
      expect(byName.get("nested")?.isDirectory).toBe(true);
      expect(byName.get("nested")?.uri).toBe("asset:///harness/nested/");
    });

    it("resolves entries by kind through the factory", () => {
      expect(FileSystem.entry(HELLO_URI).isDirectory).toBe(false);
      expect(FileSystem.entry("asset:///harness").isDirectory).toBe(true);
      expect(FileSystem.entry("asset:///harness").uri).toBe("asset:///harness/");
      expect(() => FileSystem.entry("asset:///harness/missing.txt")).toThrow(/\bnotFound:/);
      expect(() => FileSystem.entry("asset:///missing/")).toThrow(/\bnotFound:/);
    });

    it("findEntry finds assets by kind and returns undefined for missing assets", () => {
      expect(FileSystem.findEntry(HELLO_URI)?.isDirectory).toBe(false);
      expect(FileSystem.findEntry("asset:///harness")?.isDirectory).toBe(true);
      expect(FileSystem.findEntry("asset:///harness")?.uri).toBe("asset:///harness/");
      expect(FileSystem.findEntry("asset:///harness/missing.txt")).toBeUndefined();
      expect(FileSystem.findEntry("asset:///missing/")).toBeUndefined();
    });

    it("rejects every write with permissionDenied", async () => {
      const harness = FileSystem.directory("asset:///harness/");
      expect(() => harness.create()).toThrow(/\bpermissionDenied:/);
      expect(() => harness.createFile("new.txt")).toThrow(/\bpermissionDenied:/);
      expect(() => harness.createDirectory("new")).toThrow(/\bpermissionDenied:/);
      await expect(harness.remove()).rejects.toThrow(/\bpermissionDenied:/);
      await expect(harness.rename("renamed")).rejects.toThrow(/\bpermissionDenied:/);
      expect(harness.exists).toBe(true);
      const missing = FileSystem.directory("asset:///harness/new/");
      expect(() => missing.create()).toThrow(/\bpermissionDenied:/);
      expect(() => missing.create({ intermediates: true })).toThrow(/\bpermissionDenied:/);
      expect(missing.exists).toBe(false);
    });
  });

  describe("relocation out of the bundle", () => {
    const base = setupCacheRoot("harness-assets");
    let root: Directory;
    let sequence = 0;

    beforeEach(() => {
      root = FileSystem.directory(`${base.uri}${++sequence}/`);
      root.create();
    });

    afterEach(async () => {
      await root.remove({ idempotent: true });
    });

    it("copies an asset file to a File destination", async () => {
      const target = FileSystem.file(`${root.uri}copy.txt`);
      await FileSystem.file(HELLO_URI).copy(target);
      expect(await target.text()).toBe(HELLO_TEXT);
      expect(target.size).toBe(26);
    });

    it("copies an asset file into an existing directory as a child", async () => {
      await FileSystem.file(HELLO_URI).copy(root);
      expect(await FileSystem.file(`${root.uri}hello.txt`).text()).toBe(HELLO_TEXT);
    });

    it("applies the overwrite rules to the File destination", async () => {
      const target = FileSystem.file(`${root.uri}copy.txt`);
      await target.writeText("a much longer original");
      const source = FileSystem.file(HELLO_URI);
      await expect(source.copy(target)).rejects.toThrow(/\balreadyExists:/);
      expect(await target.text()).toBe("a much longer original");
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe(HELLO_TEXT);
      const asFile = FileSystem.file(`${root.uri}taken`);
      root.createDirectory("taken");
      await expect(source.copy(asFile, { overwrite: true })).rejects.toThrow(/\bisADirectory:/);
    });

    it("copies an asset directory tree to a Directory destination", async () => {
      const target = FileSystem.directory(`${root.uri}tree/`);
      await FileSystem.directory("asset:///harness/").copy(target);
      expect(await FileSystem.file(`${target.uri}hello.txt`).hash("sha256")).toBe(HELLO_SHA256);
      expect(await FileSystem.file(`${target.uri}nested/deep.txt`).hash("sha256")).toBe(
        DEEP_SHA256,
      );
      // An existing destination directory receives a child named after the source.
      await FileSystem.directory("asset:///harness/").copy(root);
      expect(await FileSystem.file(`${root.uri}harness/nested/deep.txt`).text()).toBe("deep");
      await expect(FileSystem.directory("asset:///harness/").copy(root)).rejects.toThrow(
        /\balreadyExists:/,
      );
      await FileSystem.directory("asset:///harness/").copy(root, { overwrite: true });
      expect(await FileSystem.file(`${root.uri}harness/hello.txt`).text()).toBe(HELLO_TEXT);
    });

    it("rejects copying a missing asset", async () => {
      const target = FileSystem.file(`${root.uri}copy.txt`);
      await expect(FileSystem.file("asset:///harness/missing.txt").copy(target)).rejects.toThrow(
        /\bnotFound:/,
      );
      expect(target.exists).toBe(false);
    });

    it("rejects moving or renaming an asset", async () => {
      const source = FileSystem.file(HELLO_URI);
      await expect(source.move(FileSystem.file(`${root.uri}moved.txt`))).rejects.toThrow(
        /\bpermissionDenied:/,
      );
      await expect(source.rename("renamed.txt")).rejects.toThrow(/\bpermissionDenied:/);
      expect(source.uri).toBe(HELLO_URI);
      expect(source.exists).toBe(true);
      expect(FileSystem.file(`${root.uri}moved.txt`).exists).toBe(false);
    });
  });

  describe("handles", () => {
    let handles: Array<FileHandle>;

    beforeEach(() => {
      handles = [];
    });

    afterEach(() => {
      for (const handle of handles) {
        handle.close();
      }
    });

    function open(): FileHandle {
      const handle = FileSystem.file(HELLO_URI).open("read");
      handles.push(handle);

      return handle;
    }

    it("reads sequentially with size and offset tracking", () => {
      const handle = open();
      expect(handle.mode).toBe("read");
      expect(handle.getSize()).toBe(26);
      expect(handle.getOffset()).toBe(0);
      expect(ascii(handle.readBytes(5))).toBe("Hello");
      expect(handle.getOffset()).toBe(5);
      expect(ascii(handle.readBytes(100))).toBe(" from the app bundle.");
      expect(handle.getOffset()).toBe(26);
      expect(handle.readBytes(1).byteLength).toBe(0);
    });

    it("seeks backwards, forwards, and past the end", () => {
      const handle = open();
      handle.readBytes(10);
      handle.seek(6);
      expect(ascii(handle.readBytes(4))).toBe("from");
      handle.seek(22);
      expect(ascii(handle.readBytes(10))).toBe("dle.");
      handle.seek(100);
      expect(handle.getOffset()).toBe(100);
      expect(handle.readBytes(1).byteLength).toBe(0);
      handle.seek(0);
      expect(ascii(handle.readBytes(5))).toBe("Hello");
    });

    it("validates arguments and closed state like a file handle", () => {
      const handle = open();
      expect(() => handle.seek(-1)).toThrow(/\binvalidArgument:/);
      expect(() => handle.readBytes(1.5)).toThrow(/\binvalidArgument:/);
      expect(() => handle.writeBytes(new Uint8Array([1]).buffer)).toThrow(/\bpermissionDenied:/);
      handle.close();
      handle.close();
      expect(handle.isOpen).toBe(false);
      expect(() => handle.readBytes(1)).toThrow(/\bhandleClosed:/);
    });

    it("rejects write modes and missing assets at open", () => {
      const file = FileSystem.file(HELLO_URI);
      expect(() => file.open("write")).toThrow(/\bpermissionDenied:/);
      expect(() => file.open("readwrite")).toThrow(/\bpermissionDenied:/);
      expect(() => file.open("append")).toThrow(/\bpermissionDenied:/);
      expect(() => file.open("truncate")).toThrow(/\bpermissionDenied:/);
      expect(() => FileSystem.file("asset:///harness/missing.txt").open()).toThrow(/\bnotFound:/);
    });
  });
});

// example/android/app/src/main/java/com/nitrofilemanagerexample/HarnessContentProvider.kt
const CONTENT_AUTHORITY = "content://com.nitrofilemanagerexample.harness/";

const CONTENT_BACKING_DIRECTORY = `${FileSystem.cacheDirectory}harness-content/`;

function contentFile(documentName: string): File {
  return FileSystem.file(`${CONTENT_AUTHORITY}${documentName}`);
}

/**
 * A generic content provider exposes single documents: there are no directories,
 * parents, or sibling names, and the provider decides what may be written or
 * deleted. Documents are created through `file://` in the backing directory and
 * read back through `content://`, so both views of the same bytes are checked.
 * Names starting with `readonly-` are served read-only; `.harness` names report a
 * provider MIME type that no extension map would produce. `pipe-` names report no
 * size and stream through a pipe; `badtype-` names fail the provider type query.
 * `unsupportedmode-` names refuse `wa` and `rw` with `FileNotFoundException`, as
 * Google Drive does. `ignoredmode-` names serve a read-only descriptor for any mode.
 */
describe("content:// backend", () => {
  let backing: Directory;
  let sequence = 0;
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  /** A document name unique to this run and test. */
  function name(suffix: string): string {
    return `${runId}-${sequence}-${suffix}`;
  }

  /** A document the provider serves read-only: the `readonly-` prefix must come first. */
  function readOnlyName(suffix: string): string {
    return `readonly-${name(suffix)}`;
  }

  /** A document whose provider refuses `wa`/`rw` the way Google Drive does: the prefix must come first. */
  function unsupportedModeName(suffix: string): string {
    return `unsupportedmode-${name(suffix)}`;
  }

  /** A document served read-only whatever mode is asked for: the `ignoredmode-` prefix must come first. */
  function ignoredModeName(suffix: string): string {
    return `ignoredmode-${name(suffix)}`;
  }

  /** A document the provider streams through a pipe with no size: the `pipe-` prefix must come first. */
  function pipeName(suffix: string): string {
    return `pipe-${name(suffix)}`;
  }

  function backingFile(documentName: string): File {
    return FileSystem.file(`${backing.uri}${documentName}`);
  }

  it("copies and overwrites multiple chunks without provider append support", async () => {
    const source = backingFile(name("source.bin"));
    const bytes = new Uint8Array(256 * 1024 + 13);

    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = index % 251;
    }

    await source.writeBytes(bytes.buffer);
    const target = await document(`noappend-${name("target.bin")}`, "old contents");
    await source.copy(target, { overwrite: true });
    expect(await target.hash("sha256")).toBe(await source.hash("sha256"));
    await source.writeText("short");
    await source.copy(target, { overwrite: true });
    expect(await target.text()).toBe("short");
    await source.writeText("");
    await source.copy(target, { overwrite: true });
    expect(target.size).toBe(0);
  });

  /** Create the document through the backing directory and return its content:// view. */
  async function document(documentName: string, text: string): Promise<File> {
    await backingFile(documentName).writeText(text);

    return contentFile(documentName);
  }

  /**
   * The sharing suites and QA drivers create the backing directory when it is missing and
   * remove only their own documents, so an empty directory is its resting state. Entries
   * left in it belong to someone else: they would collide with the fixed names used here and
   * be destroyed by the removal after each test, so the test that finds them fails instead.
   */
  beforeEach(async () => {
    sequence += 1;
    backing = FileSystem.directory(CONTENT_BACKING_DIRECTORY);

    if (backing.exists) {
      const leftovers = (await backing.list()).map((entry) => entry.basename);

      if (leftovers.length > 0) {
        throw new Error(
          `${backing.uri} still holds ${leftovers.join(", ")}: a suite or QA driver did not remove its documents`,
        );
      }
    } else {
      backing.create({ intermediates: true });
    }
  });

  afterEach(async () => {
    await backing.remove({ idempotent: true });
  });

  describe("identity and metadata", () => {
    it("resolves a document with provider metadata and no parent", async () => {
      const before = Date.now() - 2000;
      const file = await document(name("a.txt"), "hello");
      const after = Date.now() + 2000;
      expect(file.uri).toBe(`${CONTENT_AUTHORITY}${name("a.txt")}`);
      expect(file.basename).toBe(name("a.txt"));
      expect(file.parentUri).toBeUndefined();
      expect(file.isDirectory).toBe(false);
      expect(file.type).toBe("text/plain");
      expect(file.exists).toBe(true);
      expect(file.size).toBe(5);
      expect(file.modificationTime).toBeGreaterThanOrEqual(before);
      expect(file.modificationTime).toBeLessThanOrEqual(after);
      const info = file.info();
      expect(info.uri).toBe(file.uri);
      expect(info.exists).toBe(true);
      expect(info.isDirectory).toBe(false);
      expect(info.size).toBe(5);
      expect(info.type).toBe("text/plain");
      expect(info.modificationTime).toBe(file.modificationTime);
    });

    it("lowercases the scheme and otherwise preserves the spelling", async () => {
      await backingFile(name("b c.txt")).writeText("spaced");
      const encoded = `${CONTENT_AUTHORITY}${name("b%20c.txt")}`;
      const file = FileSystem.file(encoded.replace("content://", "CONTENT://"));
      expect(file.uri).toBe(encoded);
      expect(file.basename).toBe(name("b c.txt"));
      expect(await file.text()).toBe("spaced");
    });

    it("rejects a missing authority, a fragment, and control characters", () => {
      expect(() => FileSystem.file("content:///a.txt")).toThrow(/\binvalidPath:/);
      expect(() => FileSystem.file(`${CONTENT_AUTHORITY}a.txt#x`)).toThrow(/\binvalidPath:/);
      expect(() => FileSystem.file(`${CONTENT_AUTHORITY}a\tb.txt`)).toThrow(/\binvalidPath:/);
    });

    it("prefers the provider MIME type and falls back to the extension", async () => {
      const provided = await document(name("x.harness"), "x");
      expect(provided.type).toBe("application/x-harness");
      expect(provided.info().type).toBe(provided.type);
      expect((await document(name("notes.md"), "x")).type).toBe("text/markdown");
      expect(contentFile(name("noext")).type).toBeUndefined();
    });

    it("falls back to the extension when the provider type query fails", async () => {
      // ContentResolver.getType swallows a provider's exception and answers null, so the
      // failure never reaches the backend; the getter falls back like an absent answer.
      const file = await document(`badtype-${name("notes.md")}`, "x");
      expect(file.type).toBe("text/markdown");
      expect(contentFile(`badtype-${name("noext")}`).type).toBeUndefined();
      expect(file.exists).toBe(true);
      expect(await file.text()).toBe("x");
    });

    it("reports an unknown size as undefined for a streamed document without reading it", async () => {
      const file = await document(pipeName("stream.txt"), HELLO_TEXT);
      expect(file.exists).toBe(true);
      expect(file.size).toBeUndefined();
      expect(file.info()).toMatchObject({ exists: true, size: undefined });
      expect(FileSystem.entry(file.uri).uri).toBe(file.uri);
      expect(await file.text()).toBe(HELLO_TEXT);
      expect(await file.hash("sha256")).toBe(
        await backingFile(pipeName("stream.txt")).hash("sha256"),
      );
    });

    it("reports a missing document as absent and rejects reading it", async () => {
      const missing = contentFile(name("missing.txt"));
      expect(missing.exists).toBe(false);
      expect(missing.size).toBeUndefined();
      expect(missing.modificationTime).toBeUndefined();
      expect(missing.info().exists).toBe(false);
      await expect(missing.text()).rejects.toThrow(/\bnotFound:/);
      await expect(missing.bytes()).rejects.toThrow(/\bnotFound:/);
      await expect(missing.hash("md5")).rejects.toThrow(/\bnotFound:/);
      expect(() => missing.open()).toThrow(/\bnotFound:/);
    });

    it("resolves documents through the factory and never as directories", async () => {
      const file = await document(name("a.txt"), "hello");
      const resolved = FileSystem.entry(file.uri);
      expect(resolved.isDirectory).toBe(false);
      expect(resolved.uri).toBe(file.uri);
      expect(() => FileSystem.entry(`${CONTENT_AUTHORITY}${name("missing.txt")}`)).toThrow(
        /\bnotFound:/,
      );
      expect(() => FileSystem.directory(`${CONTENT_AUTHORITY}${name("a.txt")}`)).toThrow(
        /\bunsupportedScheme:/,
      );
      expect(() => FileSystem.directory(CONTENT_AUTHORITY)).toThrow(/\bunsupportedScheme:/);
    });

    it("findEntry finds provider documents and returns undefined for missing documents", async () => {
      const file = await document(name("found.txt"), "found");
      expect(FileSystem.findEntry(file.uri)?.isDirectory).toBe(false);
      expect(FileSystem.findEntry(file.uri)?.uri).toBe(file.uri);
      expect(FileSystem.findEntry(`${CONTENT_AUTHORITY}${name("missing.txt")}`)).toBeUndefined();
    });
  });

  describe("reads and writes", () => {
    it("reads text, bytes, base64, and hashes", async () => {
      const file = await document(name("hello.txt"), HELLO_TEXT);
      expect(await file.text()).toBe(HELLO_TEXT);
      expect(ascii(await file.bytes())).toBe(HELLO_TEXT);
      expect(await file.base64()).toBe(HELLO_BASE64);
      expect(await file.hash("sha256")).toBe(HELLO_SHA256);
    });

    it("replaces and appends through every writer, visible through both schemes", async () => {
      const file = await document(name("w.txt"), "a much longer original");
      await file.writeText("short");
      expect(await file.text()).toBe("short");
      expect(file.size).toBe(5);
      await file.writeText("+more", { append: true });
      expect(await file.text()).toBe("short+more");
      await file.writeBytes(new Uint8Array([104, 105]).buffer);
      expect(await file.text()).toBe("hi");
      await file.writeBytes(new Uint8Array([33]).buffer, { append: true });
      expect(await file.text()).toBe("hi!");
      await file.writeBase64("AAE=");
      expect(Array.from(new Uint8Array(await file.bytes()))).toEqual([0, 1]);
      await file.writeBase64("Ag==", { append: true });
      expect(Array.from(new Uint8Array(await file.bytes()))).toEqual([0, 1, 2]);
      expect(Array.from(new Uint8Array(await backingFile(name("w.txt")).bytes()))).toEqual([
        0, 1, 2,
      ]);
    });

    it("creates only by truncating an existing document", async () => {
      const file = await document(name("c.txt"), "hello");
      expect(() => file.create()).toThrow(/\balreadyExists:/);
      expect(await file.text()).toBe("hello");
      file.create({ overwrite: true });
      expect(file.size).toBe(0);
      const missing = contentFile(name("missing.txt"));
      expect(() => missing.create()).toThrow(/\bnotFound:/);
      expect(() => missing.create({ intermediates: true })).toThrow(/\bnotFound:/);
      await expect(missing.writeText("x")).rejects.toThrow(/\bnotFound:/);
      expect(missing.exists).toBe(false);
    });

    it("rejects a bad base64 payload before touching the document", async () => {
      const file = await document(name("b64.txt"), "kept");
      await expect(file.writeBase64("***")).rejects.toThrow(/\binvalidArgument:/);
      expect(await file.text()).toBe("kept");
    });

    it("surfaces a provider that refuses writes as permissionDenied", async () => {
      const file = await document(readOnlyName("doc.txt"), "locked");
      await expect(file.writeText("x")).rejects.toThrow(/\bpermissionDenied:/);
      await expect(file.writeText("x", { append: true })).rejects.toThrow(/\bpermissionDenied:/);
      expect(() => file.create({ overwrite: true })).toThrow(/\bpermissionDenied:/);
      await expect(file.remove()).rejects.toThrow(/\bpermissionDenied:/);
      expect(await file.text()).toBe("locked");
      expect(file.exists).toBe(true);
    });

    it("reports a refused append mode on an existing document as permissionDenied, not notFound", async () => {
      // Google Drive throws FileNotFoundException("Unsupported mode: wa") for a document
      // that exists; the code must not claim the document is missing.
      const file = await document(unsupportedModeName("append.txt"), "kept");
      await expect(file.writeText("more", { append: true })).rejects.toThrow(/\bpermissionDenied:/);
      expect(await file.text()).toBe("kept");
      expect(file.exists).toBe(true);
      await file.writeText("replaced");
      expect(await file.text()).toBe("replaced");
    });

    it("keeps notFound for a missing document whose provider refuses the mode first", async () => {
      const missing = contentFile(unsupportedModeName("missing.txt"));
      await expect(missing.writeText("x", { append: true })).rejects.toThrow(/\bnotFound:/);
      expect(missing.exists).toBe(false);
    });

    it("removes a document through the provider", async () => {
      const file = await document(name("r.txt"), "bye");
      await file.remove();
      expect(file.exists).toBe(false);
      expect(backingFile(name("r.txt")).exists).toBe(false);
      await expect(file.remove()).rejects.toThrow(/\bnotFound:/);
      await file.remove({ idempotent: true });
    });
  });

  describe("relocation", () => {
    it("copies a document to a File destination and into a Directory", async () => {
      const source = await document(name("src.txt"), HELLO_TEXT);
      const target = backingFile("copy.txt");
      await source.copy(target);
      expect(await target.text()).toBe(HELLO_TEXT);
      const folder = FileSystem.directory(`${backing.uri}folder/`);
      folder.create();
      await source.copy(folder);
      // The child takes the provider's display name.
      expect(await FileSystem.file(`${folder.uri}${name("src.txt")}`).text()).toBe(HELLO_TEXT);
      expect(await source.text()).toBe(HELLO_TEXT);
    });

    it("applies the overwrite rules to a File destination", async () => {
      const source = await document(name("src.txt"), "new");
      const target = backingFile("taken.txt");
      await target.writeText("a much longer original");
      await expect(source.copy(target)).rejects.toThrow(/\balreadyExists:/);
      expect(await target.text()).toBe("a much longer original");
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe("new");
      const asFile = backingFile("folder");
      backing.createDirectory("folder");
      await expect(source.copy(asFile, { overwrite: true })).rejects.toThrow(/\bisADirectory:/);
    });

    it("copies a file:// or asset:// source onto an existing document", async () => {
      const target = await document(name("dst.txt"), "a much longer original");
      const local = backingFile("local.txt");
      await local.writeText("local");
      await expect(local.copy(target)).rejects.toThrow(/\balreadyExists:/);
      expect(await target.text()).toBe("a much longer original");
      await local.copy(target, { overwrite: true });
      expect(await target.text()).toBe("local");
      await FileSystem.file(HELLO_URI).copy(target, { overwrite: true });
      expect(await target.text()).toBe(HELLO_TEXT);
      expect(await backingFile(name("dst.txt")).text()).toBe(HELLO_TEXT);
    });

    it("cannot create a document as a copy destination", async () => {
      const local = backingFile("local.txt");
      await local.writeText("local");
      const missing = contentFile(name("missing.txt"));
      await expect(local.copy(missing)).rejects.toThrow(/\bnotFound:/);
      await expect(local.copy(missing, { overwrite: true })).rejects.toThrow(/\bnotFound:/);
      expect(missing.exists).toBe(false);
      const readonly = await document(readOnlyName("dst.txt"), "locked");
      await expect(local.copy(readonly, { overwrite: true })).rejects.toThrow(
        /\bpermissionDenied:/,
      );
      expect(await readonly.text()).toBe("locked");
    });

    it("moves a document out of the provider by copy and delete", async () => {
      const source = await document(name("mv.txt"), "moving");
      const target = backingFile("moved.txt");
      await source.move(target);
      expect(source.uri).toBe(target.uri);
      expect(source.basename).toBe("moved.txt");
      expect(await source.text()).toBe("moving");
      expect(contentFile(name("mv.txt")).exists).toBe(false);
      expect(backingFile(name("mv.txt")).exists).toBe(false);
    });

    it("moves a local file onto an existing document", async () => {
      const target = await document(name("dst.txt"), "old");
      const local = backingFile("local.txt");
      await local.writeText("local");
      await expect(local.move(target)).rejects.toThrow(/\balreadyExists:/);
      await local.move(target, { overwrite: true });
      expect(local.uri).toBe(target.uri);
      expect(await target.text()).toBe("local");
      expect(backingFile("local.txt").exists).toBe(false);
    });

    it("rejects renaming, and moving a document the provider will not delete", async () => {
      const source = await document(name("n.txt"), "named");
      await expect(source.rename("other.txt")).rejects.toThrow(/\bpermissionDenied:/);
      expect(source.uri).toBe(`${CONTENT_AUTHORITY}${name("n.txt")}`);
      const locked = await document(readOnlyName("mv.txt"), "locked");
      await expect(locked.move(backingFile("escaped.txt"))).rejects.toThrow(/\bpermissionDenied:/);
      expect(locked.uri).toBe(`${CONTENT_AUTHORITY}${readOnlyName("mv.txt")}`);
      expect(await locked.text()).toBe("locked");
    });

    it("rejects a missing source", async () => {
      const target = backingFile("copy.txt");
      await expect(contentFile(name("missing.txt")).copy(target)).rejects.toThrow(/\bnotFound:/);
      await expect(contentFile(name("missing.txt")).move(target)).rejects.toThrow(/\bnotFound:/);
      expect(target.exists).toBe(false);
    });
  });

  describe("handles", () => {
    let handles: Array<FileHandle>;

    beforeEach(() => {
      handles = [];
    });

    afterEach(() => {
      for (const handle of handles) {
        handle.close();
      }
    });

    function open(file: File, mode?: FileOpenMode): FileHandle {
      const handle = file.open(mode);
      handles.push(handle);

      return handle;
    }

    it("reads with size, offset, and seeking", async () => {
      const handle = open(await document(name("h.txt"), HELLO_TEXT));
      expect(handle.mode).toBe("read");
      expect(handle.getSize()).toBe(26);
      expect(ascii(handle.readBytes(5))).toBe("Hello");
      expect(handle.getOffset()).toBe(5);
      handle.seek(22);
      expect(ascii(handle.readBytes(10))).toBe("dle.");
      handle.seek(100);
      expect(handle.readBytes(1).byteLength).toBe(0);
      handle.seek(6);
      expect(ascii(handle.readBytes(4))).toBe("from");
      expect(() => handle.writeBytes(new Uint8Array([1]).buffer)).toThrow(/\bpermissionDenied:/);
    });

    it("writes in place without truncating, and appends at the end", async () => {
      const file = await document(name("rw.txt"), "0123456789");
      const writer = open(file, "write");
      writer.writeBytes(new Uint8Array([97, 98]).buffer);
      expect(writer.getOffset()).toBe(2);
      expect(() => writer.readBytes(1)).toThrow(/\bpermissionDenied:/);
      writer.close();
      expect(await file.text()).toBe("ab23456789");

      const both = open(file, "readwrite");
      both.seek(8);
      both.writeBytes(new Uint8Array([88, 89, 90]).buffer);
      both.seek(0);
      expect(ascii(both.readBytes(11))).toBe("ab234567XYZ");
      both.close();

      const appender = open(file, "append");
      expect(appender.getOffset()).toBe(11);
      appender.writeBytes(new Uint8Array([33]).buffer);
      appender.close();
      expect(await file.text()).toBe("ab234567XYZ!");
      expect(await backingFile(name("rw.txt")).text()).toBe("ab234567XYZ!");
    });

    it("truncates a content document on open and permits writes without reads", async () => {
      const file = await document(name("truncate.txt"), "original contents");
      const handle = open(file, "truncate");
      expect(handle.mode).toBe("truncate");
      expect(handle.getOffset()).toBe(0);
      expect(handle.getSize()).toBe(0);
      expect(() => handle.readBytes(1)).toThrow(/\bpermissionDenied:/);
      handle.writeBytes(new Uint8Array([104, 105]).buffer);
      handle.close();
      expect(await file.text()).toBe("hi");
      expect(await backingFile(name("truncate.txt")).text()).toBe("hi");
    });

    it("truncates a content document through a handle", async () => {
      const file = await document(name("cut.txt"), "0123456789");
      const both = open(file, "readwrite");
      both.seek(8);
      both.truncate(4);
      expect(both.getSize()).toBe(4);
      expect(both.getOffset()).toBe(4);
      both.truncate(6);
      expect(both.getSize()).toBe(6);
      both.seek(0);
      expect(Array.from(new Uint8Array(both.readBytes(10)))).toEqual([48, 49, 50, 51, 0, 0]);
      both.close();

      const appender = open(file, "append");
      appender.truncate(2);
      expect(appender.getOffset()).toBe(2);
      appender.writeBytes(new Uint8Array([33]).buffer);
      appender.truncate(5);
      appender.writeBytes(new Uint8Array([63]).buffer);
      appender.close();
      const expected = [48, 49, 33, 0, 0, 63];
      expect(Array.from(new Uint8Array(await file.bytes()))).toEqual(expected);
      expect(Array.from(new Uint8Array(await backingFile(name("cut.txt")).bytes()))).toEqual(
        expected,
      );
    });

    it("reports a provider's read-only descriptor as ioError on truncate", async () => {
      const file = await document(ignoredModeName("h.txt"), "kept");
      const handle = open(file, "readwrite");
      expect(() => handle.truncate(2)).toThrow(/\bioError:/);
      expect(handle.getSize()).toBe(4);
      expect(await backingFile(ignoredModeName("h.txt")).text()).toBe("kept");
    });

    it("rejects a streamed document at open instead of returning an unusable handle", async () => {
      const streamed = await document(pipeName("h.txt"), HELLO_TEXT);
      expect(() => streamed.open()).toThrow(/\bioError:.*seek/);
      expect(await streamed.text()).toBe(HELLO_TEXT);
    });

    it("streams a document the provider serves through a pipe, over several reads", async () => {
      const bytes = new Uint8Array(256 * 1024 + 13);

      for (let index = 0; index < bytes.length; index++) {
        bytes[index] = index % 251;
      }

      const source = backingFile(pipeName("stream.bin"));
      await source.writeBytes(bytes.buffer);
      const copy = backingFile(name("streamed.bin"));
      await contentFile(pipeName("stream.bin")).readableStream().pipeTo(copy.writableStream());
      expect(await copy.hash("sha256")).toBe(await source.hash("sha256"));
    });

    it("rejects write modes on a read-only document and any mode on a missing one", async () => {
      const locked = await document(readOnlyName("h.txt"), "locked");
      expect(ascii(open(locked, "read").readBytes(6))).toBe("locked");
      expect(() => locked.open("write")).toThrow(/\bpermissionDenied:/);
      expect(() => locked.open("readwrite")).toThrow(/\bpermissionDenied:/);
      expect(() => locked.open("append")).toThrow(/\bpermissionDenied:/);
      expect(() => locked.open("truncate")).toThrow(/\bpermissionDenied:/);
      expect(await locked.text()).toBe("locked");
      expect(() => contentFile(name("missing.txt")).open("readwrite")).toThrow(/\bnotFound:/);
      expect(() => contentFile(name("missing.txt")).open("truncate")).toThrow(/\bnotFound:/);
      expect(backingFile(name("missing.txt")).exists).toBe(false);
    });

    it("rejects handle modes the provider refuses on an existing document as permissionDenied", async () => {
      const file = await document(unsupportedModeName("h.txt"), "kept");
      expect(() => file.open("append")).toThrow(/\bpermissionDenied:/);
      expect(() => file.open("readwrite")).toThrow(/\bpermissionDenied:/);
      expect(() => file.open("write")).toThrow(/\bpermissionDenied:/);
      expect(ascii(open(file, "read").readBytes(4))).toBe("kept");
      expect(() => contentFile(unsupportedModeName("gone.txt")).open("append")).toThrow(
        /\bnotFound:/,
      );
    });
  });
});
