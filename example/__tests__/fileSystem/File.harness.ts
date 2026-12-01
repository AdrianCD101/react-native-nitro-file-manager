import { Platform } from "react-native";
import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory, File, HashAlgorithm } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

/**
 * Shared `File` suite for both runners.
 *
 * Platform splits: Linux `stat` carries no birth time and `android.system.Os` does
 * not expose `statx`, so Android reports `creationTime` as `undefined` rather than
 * echoing the modification time as Expo does. A literal NUL in a URI or a new name is
 * rejected in JS on both platforms, because the JNI bridge would truncate it before
 * Kotlin saw it.
 */
const isAndroid = Platform.OS === "android";

const SAMPLE_BYTES = [0, 1, 127, 128, 255];

const SAMPLE_BASE64 = "AAF/gP8=";

function toArray(buffer: ArrayBuffer): Array<number> {
  return Array.from(new Uint8Array(buffer));
}

function bytesOf(values: Array<number>): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

const ALGORITHMS: Array<HashAlgorithm> = ["md5", "sha1", "sha256", "sha512"];

// Reference digests computed with md5(1) and shasum(1).
const VECTORS = {
  "": {
    md5: "d41d8cd98f00b204e9800998ecf8427e",
    sha1: "da39a3ee5e6b4b0d3255bfef95601890afd80709",
    sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    sha512:
      "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e",
  },
  abc: {
    md5: "900150983cd24fb0d6963f7d28e17f72",
    sha1: "a9993e364706816aba3e25717850c26c9cd0d89d",
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    sha512:
      "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
  },
  "The quick brown fox jumps over the lazy dog": {
    md5: "9e107d9d372bb6826bd81d3542a419d6",
    sha1: "2fd4e1c67a2d28fced849ee1bb76e7391b93eb12",
    sha256: "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592",
    sha512:
      "07e547d9586f6a73f73fbac0435ed76951218fb7d0c8d788a309d785436bbb642e93a252a954f23912547d1e8a3b5ed6e1bfd7097821233fa0538f3db854fee6",
  },
} satisfies Record<string, Record<HashAlgorithm, string>>;

// One million 'a' bytes: the classic multi-block vector, larger than one read chunk.
const MILLION_A = {
  md5: "7707d6ae4e027c70eea2a935c2296f21",
  sha1: "34aa973cd4c4daa4f61eeb2bdbad27316534016f",
  sha256: "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
  sha512:
    "e718483d0ce769644e2e42c7bc15b4638e1f98b13b2044285632a803afa973ebde0ff244877ea60a4cb0432ce577c31beb009c5c2c49aa2e4eadb217ad8cc09b",
} satisfies Record<HashAlgorithm, string>;

const DIGEST_HEX_LENGTH = {
  md5: 32,
  sha1: 40,
  sha256: 64,
  sha512: 128,
} satisfies Record<HashAlgorithm, number>;

describe("File", () => {
  describe("identity, text, and lifecycle", () => {
    const base = setupCacheRoot("harness-file");
    let file: File;
    let ownFiles: Array<File>;
    let sequence = 0;

    beforeEach(() => {
      ownFiles = [];
      file = FileSystem.createFile(`${base.uri}file-${++sequence}.txt`);
      ownFiles.push(file);
    });

    afterEach(async () => {
      await Promise.all(ownFiles.map((entry) => entry.remove({ idempotent: true })));
    });

    it("constructs a file without creating it on disk", () => {
      expect(file.exists).toBe(false);
      expect(FileSystem.createFile(file.uri).exists).toBe(false);
    });

    it("reports file identity and its containing directory before creation", () => {
      expect(file.uri).toBe(`${base.uri}file-${sequence}.txt`);
      expect(file.basename).toBe(`file-${sequence}.txt`);
      expect(file.parentUri).toBe(base.uri);
      expect(file.isDirectory).toBe(false);
    });

    it("reports missing metadata without inventing size or timestamps", () => {
      expect(file.size).toBeUndefined();
      expect(file.creationTime).toBeUndefined();
      expect(file.modificationTime).toBeUndefined();
      const info = file.info();
      expect(info.uri).toBe(file.uri);
      expect(info.exists).toBe(false);
      expect(info.isDirectory).toBe(false);
      expect(info.size).toBeUndefined();
      expect(info.creationTime).toBeUndefined();
      expect(info.modificationTime).toBeUndefined();
    });

    it("creates an empty file synchronously", async () => {
      file.create();
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
      expect(await file.text()).toBe("");
    });

    it("accepts explicit creation options when the parent exists", () => {
      file.create({ intermediates: false, overwrite: false });
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
    });

    it("reports the MIME type of an existing text file", () => {
      file.create();
      expect(file.type).toBe("text/plain");
      expect(file.info().type).toBe(file.type);
    });

    it("reports inferred MIME for missing files and absence for unknown names", async () => {
      expect(file.info().type).toBe("text/plain");
      const unknown = FileSystem.createFile(file.uri.replace(/\.txt$/, "-extensionless"));
      ownFiles.push(unknown);
      await unknown.writeText("bytes do not determine MIME");
      expect(unknown.type).toBeUndefined();
      expect(unknown.info().type).toBeUndefined();
    });

    it("measures Unicode content in UTF-8 bytes rather than JS code units", async () => {
      const text = "A\u00e9\u4e2d\ud83d\ude00";
      await file.writeText(text);
      expect(await file.text()).toBe(text);
      expect(file.size).toBe(10);
      expect(file.info().size).toBe(10);
    });

    it("reports real timestamps in milliseconds", async () => {
      const before = Date.now() - 2000;
      await file.writeText("timestamp");
      const after = Date.now() + 2000;
      const info = file.info();

      for (const time of [file.modificationTime, info.modificationTime]) {
        expect(time).toBeGreaterThanOrEqual(before);
        expect(time).toBeLessThanOrEqual(after);
      }

      // Platform split (see header): no birth time on Linux, so nothing is invented.
      if (isAndroid) {
        expect(file.creationTime).toBeUndefined();
        expect(info.creationTime).toBeUndefined();
      } else {
        for (const time of [file.creationTime, info.creationTime]) {
          expect(time).toBeGreaterThanOrEqual(before);
          expect(time).toBeLessThanOrEqual(after);
        }
      }
    });

    it("returns metadata snapshots that do not change with the file", async () => {
      const missing = file.info();
      await file.writeText("abc");
      const present = file.info();
      await file.writeText("longer");
      expect(missing.exists).toBe(false);
      expect(missing.size).toBeUndefined();
      expect(present.uri).toBe(file.uri);
      expect(present.exists).toBe(true);
      expect(present.isDirectory).toBe(false);
      expect(present.size).toBe(3);
      expect(file.info().size).toBe(6);
    });

    it("round-trips text through a percent-encoded Unicode filename", async () => {
      const basename = `file-${sequence}-caf\u00e9 \u4e2d.txt`;

      const unicodeFile = FileSystem.createFile(`${base.uri}${encodeURIComponent(basename)}`);

      ownFiles.push(unicodeFile);
      await unicodeFile.writeText("\u3053\u3093\u306b\u3061\u306f \ud83c\udf0d");
      expect(unicodeFile.basename).toBe(basename);
      expect(unicodeFile.parentUri).toBe(base.uri);
      expect(await FileSystem.createFile(unicodeFile.uri).text()).toBe(
        "\u3053\u3093\u306b\u3061\u306f \ud83c\udf0d",
      );
    });

    for (const suffix of ["caf\u00e9.txt", "cafe\u0301.txt", "literal%20.txt"]) {
      it(`preserves filename code points and decodes once: ${suffix}`, async () => {
        const basename = `file-${sequence}-${suffix}`;
        const uri = `${base.uri}${encodeURIComponent(basename)}`;
        const namedFile = FileSystem.createFile(uri);
        ownFiles.push(namedFile);
        expect(namedFile.basename).toBe(basename);
        await namedFile.writeText("contents");
        const reopened = FileSystem.createFile(namedFile.uri);
        expect(reopened.basename).toBe(basename);
        expect(await reopened.text()).toBe("contents");
      });
    }

    it("preserves Unicode in the parent URI without creating directories", () => {
      const parent = `${base.uri}${encodeURIComponent(`folder-${sequence}-caf\u00e9`)}/`;
      const child = FileSystem.createFile(`${parent}child.txt`);
      expect(child.parentUri).toBe(parent);
      expect(child.exists).toBe(false);
    });

    it("writes empty content to a missing file", async () => {
      await file.writeText("");
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
      expect(await file.text()).toBe("");
    });

    it("creates a missing file on write when its parent exists", async () => {
      await file.writeText("created by write");
      const reopened = FileSystem.createFile(file.uri);
      expect(reopened.exists).toBe(true);
      expect(await reopened.text()).toBe("created by write");
    });

    it("truncates old bytes when replacing with shorter text", async () => {
      await file.writeText("a much longer original");
      await file.writeText("new");
      expect(await file.text()).toBe("new");
      expect(file.size).toBe(3);
    });

    it("truncates an existing file when writing empty text", async () => {
      await file.writeText("original");
      await file.writeText("");
      expect(await file.text()).toBe("");
      expect(file.size).toBe(0);
    });

    it("replaces text when append is explicitly false", async () => {
      await file.writeText("original");
      await file.writeText("new", { append: false });
      expect(await file.text()).toBe("new");
    });

    it("appends Unicode text without replacing existing content", async () => {
      await file.writeText("start");
      await file.writeText("\u00e9\ud83d\ude00", { append: true });
      expect(await file.text()).toBe("start\u00e9\ud83d\ude00");
      expect(file.size).toBe(11);
    });

    it("creates a missing file when appending", async () => {
      await file.writeText("first", { append: true });
      expect(file.exists).toBe(true);
      expect(await file.text()).toBe("first");
    });

    it("preserves content when creation conflicts by default", async () => {
      await file.writeText("preserve me");
      expect(() => file.create()).toThrow(/\balreadyExists:/);
      expect(() => file.create({ idempotent: true })).toThrow(/\balreadyExists:/);
      expect(await file.text()).toBe("preserve me");
    });

    it("preserves content when overwrite is explicitly false", async () => {
      await file.writeText("preserve me");
      expect(() => file.create({ overwrite: false })).toThrow(/\balreadyExists:/);
      expect(await file.text()).toBe("preserve me");
    });

    it("truncates an existing file when creation allows overwrite", async () => {
      await file.writeText("old contents");
      file.create({ overwrite: true });
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
      expect(await file.text()).toBe("");
    });

    it("rejects reading a missing file", async () => {
      await expect(file.text()).rejects.toThrow(/\bnotFound:/);
    });

    for (const operation of ["read", "write", "append", "create"] as const) {
      it(`rejects ${operation} when the parent directory is missing`, async () => {
        const child = FileSystem.createFile(`${file.uri}-missing-parent/child.txt`);
        ownFiles.push(child);

        if (operation === "read") {
          await expect(child.text()).rejects.toThrow(/\bnotFound:/);
        } else if (operation === "create") {
          expect(() => child.create()).toThrow(/\bnotFound:/);
        } else {
          await expect(
            child.writeText("content", { append: operation === "append" }),
          ).rejects.toThrow(/\bnotFound:/);
        }

        expect(child.exists).toBe(false);
      });
    }

    it("removes an existing file and refreshes live metadata", async () => {
      await file.writeText("remove me");
      await file.remove();
      expect(file.exists).toBe(false);
      expect(file.size).toBeUndefined();
      expect(file.creationTime).toBeUndefined();
      expect(file.modificationTime).toBeUndefined();
      expect(file.info().exists).toBe(false);
      await expect(file.text()).rejects.toThrow(/\bnotFound:/);
    });

    it("rejects removing a missing file by default", async () => {
      await expect(file.remove()).rejects.toThrow(/\bnotFound:/);
    });

    it("allows repeated idempotent removal", async () => {
      await file.writeText("remove me");
      await file.remove({ idempotent: true });
      await file.remove({ idempotent: true });
      expect(file.exists).toBe(false);
    });

    const invalidUris: Array<[string, (uri: string) => string, RegExp]> = [
      ["unsupported scheme", () => "https://example.com/file.txt", /\bunsupportedScheme:/],
      ["raw path", (uri) => uri.replace("file://", ""), /\binvalidPath:/],
      ["remote authority", (uri) => uri.replace("file:///", "file://remote/"), /\binvalidPath:/],
      ["query", (uri) => `${uri}?query=1`, /\binvalidPath:/],
      ["fragment", (uri) => `${uri}#fragment`, /\binvalidPath:/],
      ["malformed percent escape", (uri) => `${uri}%ZZ`, /\binvalidPath:/],
      ["encoded slash", (uri) => `${uri}%2Fchild`, /\binvalidPath:/],
      ["encoded NUL", (uri) => `${uri}%00`, /\binvalidPath:/],
    ];

    for (const [label, uri, category] of invalidUris) {
      it(`rejects a URI containing ${label}`, () => {
        expect(() => FileSystem.createFile(uri(file.uri))).toThrow(category);
      });
    }

    it("rejects constructing a file for the existing cache directory", () => {
      expect(() => FileSystem.createFile(FileSystem.cacheDirectory)).toThrow(/\bisADirectory:/);
    });
  });

  describe("binary and base64", () => {
    const base = setupCacheRoot("harness-binary");
    let file: File;
    let ownFiles: Array<File>;
    let sequence = 0;

    beforeEach(() => {
      ownFiles = [];
      file = FileSystem.createFile(`${base.uri}${++sequence}.bin`);
      ownFiles.push(file);
    });

    afterEach(async () => {
      await Promise.all(ownFiles.map((entry) => entry.remove({ idempotent: true })));
    });

    it("round-trips raw bytes through an ArrayBuffer", async () => {
      await file.writeBytes(bytesOf(SAMPLE_BYTES));
      const result = await file.bytes();
      expect(result instanceof ArrayBuffer).toBe(true);
      expect(result.byteLength).toBe(5);
      expect(toArray(result)).toEqual(SAMPLE_BYTES);
      expect(file.size).toBe(5);
    });

    it("creates a missing file when writing bytes", async () => {
      await file.writeBytes(bytesOf([42]));
      expect(FileSystem.createFile(file.uri).exists).toBe(true);
      expect(toArray(await FileSystem.createFile(file.uri).bytes())).toEqual([42]);
    });

    it("writes an empty buffer and reads it back as an empty buffer", async () => {
      await file.writeBytes(new ArrayBuffer(0));
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
      const result = await file.bytes();
      expect(result.byteLength).toBe(0);
      expect(await file.base64()).toBe("");
      expect(await file.text()).toBe("");
    });

    it("truncates an existing file when writing an empty buffer", async () => {
      await file.writeBytes(bytesOf(SAMPLE_BYTES));
      await file.writeBytes(new ArrayBuffer(0));
      expect(file.size).toBe(0);
    });

    it("replaces longer content with shorter bytes", async () => {
      await file.writeBytes(bytesOf([1, 2, 3, 4, 5, 6, 7, 8]));
      await file.writeBytes(bytesOf([9]));
      expect(toArray(await file.bytes())).toEqual([9]);
    });

    it("appends bytes without replacing existing content", async () => {
      await file.writeBytes(bytesOf([1, 2]));
      await file.writeBytes(bytesOf([3]), { append: true });
      await file.writeBytes(bytesOf([4, 5]), { append: true });
      expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5]);
    });

    it("creates a missing file when appending bytes", async () => {
      await file.writeBytes(bytesOf([7]), { append: true });
      expect(toArray(await file.bytes())).toEqual([7]);
    });

    it("copies the source buffer before writing so later mutation does not leak", async () => {
      const source = new Uint8Array([10, 20, 30]);
      await file.writeBytes(source.buffer);
      source[0] = 99;
      expect(toArray(await file.bytes())).toEqual([10, 20, 30]);
    });

    it("returns a buffer that is independent from the file", async () => {
      await file.writeBytes(bytesOf([1, 2, 3]));
      const first = await file.bytes();
      new Uint8Array(first)[0] = 200;
      expect(toArray(await file.bytes())).toEqual([1, 2, 3]);
      await file.writeBytes(bytesOf([4]));
      expect(toArray(first)).toEqual([200, 2, 3]);
    });

    it("shares bytes between text and binary views", async () => {
      await file.writeText("hello");
      expect(toArray(await file.bytes())).toEqual([104, 101, 108, 108, 111]);
      expect(await file.base64()).toBe("aGVsbG8=");
      await file.writeBytes(bytesOf([104, 105]));
      expect(await file.text()).toBe("hi");
    });

    it("rejects reading invalid UTF-8 as text while bytes still succeed", async () => {
      await file.writeBytes(bytesOf([0xff, 0xfe, 0x41]));
      await expect(file.text()).rejects.toThrow(/\bioError:/);
      expect(toArray(await file.bytes())).toEqual([0xff, 0xfe, 0x41]);
    });

    it("round-trips a megabyte of patterned bytes", async () => {
      const length = 1024 * 1024 + 3;
      const source = new Uint8Array(length);

      for (let index = 0; index < length; index++) {
        source[index] = (index * 31 + 7) & 0xff;
      }

      await file.writeBytes(source.buffer);
      expect(file.size).toBe(length);
      const result = new Uint8Array(await file.bytes());
      expect(result.length).toBe(length);

      for (const index of [0, 1, 255, 256, 65_535, 65_536, length - 2, length - 1]) {
        expect(result[index]).toBe(source[index]);
      }
    });

    it("encodes file contents as base64", async () => {
      await file.writeBytes(bytesOf(SAMPLE_BYTES));
      expect(await file.base64()).toBe(SAMPLE_BASE64);
    });

    it("decodes base64 and writes the bytes", async () => {
      await file.writeBase64(SAMPLE_BASE64);
      expect(toArray(await file.bytes())).toEqual(SAMPLE_BYTES);
      expect(file.size).toBe(5);
    });

    it("creates a missing file when writing base64", async () => {
      await file.writeBase64("aGVsbG8=");
      expect(FileSystem.createFile(file.uri).exists).toBe(true);
      expect(await file.text()).toBe("hello");
    });

    it("writes an empty file from an empty base64 string", async () => {
      await file.writeBase64("");
      expect(file.exists).toBe(true);
      expect(file.size).toBe(0);
    });

    it("replaces and appends base64 content", async () => {
      await file.writeBase64("aGVsbG8=");
      await file.writeBase64("aGk=");
      expect(await file.text()).toBe("hi");
      await file.writeBase64("IQ==", { append: true });
      expect(await file.text()).toBe("hi!");
    });

    it("accepts base64 without padding", async () => {
      await file.writeBase64("AAF/gP8");
      expect(toArray(await file.bytes())).toEqual(SAMPLE_BYTES);
      await file.writeBase64("aGk");
      expect(await file.text()).toBe("hi");
    });

    it("accepts base64 containing line breaks and spaces", async () => {
      await file.writeBase64("AAF/\r\n gP8=\n");
      expect(toArray(await file.bytes())).toEqual(SAMPLE_BYTES);
    });

    const invalidBase64: Array<[string, string]> = [
      ["characters outside the alphabet", "AAF/*P8="],
      ["URL-safe alphabet", "AAF_gP8="],
      ["content after padding", "aGk=aGk="],
      ["an impossible length", "a"],
    ];

    for (const [label, input] of invalidBase64) {
      it(`rejects base64 with ${label} without touching the file`, async () => {
        await file.writeBytes(bytesOf([1]));
        await expect(file.writeBase64(input)).rejects.toThrow(/\binvalidArgument:/);
        expect(toArray(await file.bytes())).toEqual([1]);
      });
    }

    it("does not create a file when base64 decoding fails", async () => {
      await expect(file.writeBase64("***")).rejects.toThrow(/\binvalidArgument:/);
      expect(file.exists).toBe(false);
    });

    it("rejects binary reads of a missing file", async () => {
      await expect(file.bytes()).rejects.toThrow(/\bnotFound:/);
      await expect(file.base64()).rejects.toThrow(/\bnotFound:/);
    });

    for (const operation of ["bytes", "base64"] as const) {
      it(`rejects ${operation} writes when the parent directory is missing`, async () => {
        const child = FileSystem.createFile(`${file.uri}-missing-parent/child.bin`);
        ownFiles.push(child);

        const write =
          operation === "bytes" ? child.writeBytes(bytesOf([1])) : child.writeBase64("AQ==");

        await expect(write).rejects.toThrow(/\bnotFound:/);
        expect(child.exists).toBe(false);
      });
    }
  });

  describe("hashing", () => {
    const base = setupCacheRoot("harness-hash");
    let file: File;
    let sequence = 0;

    beforeEach(() => {
      file = FileSystem.createFile(`${base.uri}${++sequence}.bin`);
    });

    afterEach(async () => {
      await file.remove({ idempotent: true });
    });

    for (const [input, digests] of Object.entries(VECTORS)) {
      const label = input === "" ? "an empty file" : `"${input}"`;

      for (const algorithm of ALGORITHMS) {
        it(`computes ${algorithm} of ${label}`, async () => {
          await file.writeText(input);
          expect(await file.hash(algorithm)).toBe(digests[algorithm]);
        });
      }
    }

    for (const algorithm of ALGORITHMS) {
      it(`streams ${algorithm} over one million bytes spanning several read chunks`, async () => {
        const buffer = new Uint8Array(1_000_000).fill(0x61);
        await file.writeBytes(buffer.buffer);
        expect(await file.hash(algorithm)).toBe(MILLION_A[algorithm]);
      });

      it(`returns lowercase hex of the expected length for ${algorithm}`, async () => {
        await file.writeBytes(new Uint8Array([0, 255, 128, 1]).buffer);
        const digest = await file.hash(algorithm);
        expect(digest.length).toBe(DIGEST_HEX_LENGTH[algorithm]);
        expect(digest).toMatch(/^[0-9a-f]+$/);
      });
    }

    it("hashes raw bytes including NUL and high bytes", async () => {
      await file.writeBytes(new Uint8Array([0, 255, 128, 1]).buffer);
      expect(await file.hash("sha256")).toBe(await FileSystem.createFile(file.uri).hash("sha256"));
      expect(await file.hash("sha256")).not.toBe(VECTORS[""]["sha256"]);
    });

    it("reflects content changes between calls", async () => {
      await file.writeText("abc");
      const before = await file.hash("sha256");
      await file.writeText("abd");
      const after = await file.hash("sha256");
      expect(before).toBe(VECTORS.abc.sha256);
      expect(after).not.toBe(before);
    });

    it("does not modify the file", async () => {
      await file.writeText("abc");
      const modificationTime = file.modificationTime;
      await file.hash("sha512");
      expect(await file.text()).toBe("abc");
      expect(file.size).toBe(3);
      expect(file.modificationTime).toBe(modificationTime);
    });

    it("rejects hashing a missing file", async () => {
      await expect(file.hash("sha256")).rejects.toThrow(/\bnotFound:/);
    });

    it("rejects hashing when the parent directory is missing", async () => {
      const child = FileSystem.createFile(`${file.uri}-missing-parent/child.bin`);
      await expect(child.hash("md5")).rejects.toThrow(/\bnotFound:/);
    });
  });

  describe("copy, move, and rename", () => {
    const base = setupCacheRoot("harness-file-relocation");
    let root: Directory;
    let sequence = 0;

    const file = (name: string) => FileSystem.createFile(`${root.uri}${name}`);
    const directory = (name: string) => FileSystem.createDirectory(`${root.uri}${name}/`);

    beforeEach(() => {
      root = FileSystem.createDirectory(`${base.uri}${++sequence}/`);
      root.create();
    });

    afterEach(async () => {
      await root.remove({ idempotent: true });
    });

    // File copy

    it("copies a file to an exact File destination without changing the source", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const target = file("b.txt");
      await source.copy(target);
      expect(source.uri).toBe(`${root.uri}a.txt`);
      expect(await source.text()).toBe("alpha");
      expect(await target.text()).toBe("alpha");
    });

    it("copies binary content faithfully", async () => {
      const source = file("a.bin");
      const bytes = new Uint8Array(300_000);

      for (let index = 0; index < bytes.length; index++) {
        bytes[index] = (index * 7) & 0xff;
      }

      await source.writeBytes(bytes.buffer);
      const target = file("b.bin");
      await source.copy(target);
      expect(await target.hash("sha256")).toBe(await source.hash("sha256"));
      expect(target.size).toBe(300_000);
    });

    it("copies a file into an existing directory as a child with the same name", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const folder = directory("folder");
      folder.create();
      await source.copy(folder);
      expect(await FileSystem.createFile(`${folder.uri}a.txt`).text()).toBe("alpha");
    });

    it("rejects copying a file into a directory that does not exist", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await expect(source.copy(directory("missing"))).rejects.toThrow(/\bnotFound:/);
      expect(directory("missing").exists).toBe(false);
    });

    it("rejects copying over an existing file unless overwrite is set", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const target = file("b.txt");
      await target.writeText("beta");
      await expect(source.copy(target)).rejects.toThrow(/\balreadyExists:/);
      expect(await target.text()).toBe("beta");
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe("alpha");
    });

    it("truncates a longer existing file when overwriting", async () => {
      const source = file("a.txt");
      await source.writeText("ab");
      const target = file("b.txt");
      await target.writeText("a much longer original");
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe("ab");
      expect(target.size).toBe(2);
    });

    it("rejects copying a file onto an existing directory even with overwrite", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      // The File object predates the directory that now occupies its path.
      const asFile = file("folder");
      directory("folder").create();
      await expect(source.copy(asFile)).rejects.toThrow(/\bisADirectory:/);
      await expect(source.copy(asFile, { overwrite: true })).rejects.toThrow(/\bisADirectory:/);
      expect(directory("folder").exists).toBe(true);
    });

    it("rejects copying a file onto itself", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await expect(source.copy(file("a.txt"))).rejects.toThrow(/\binvalidArgument:/);
      await expect(source.copy(file("a.txt"), { overwrite: true })).rejects.toThrow(
        /\binvalidArgument:/,
      );
      await expect(source.copy(root)).rejects.toThrow(/\binvalidArgument:/);
      expect(await source.text()).toBe("alpha");
    });

    it("rejects copying a missing file", async () => {
      await expect(file("missing.txt").copy(file("b.txt"))).rejects.toThrow(/\bnotFound:/);
      expect(file("b.txt").exists).toBe(false);
    });

    it("rejects copying when the destination parent is missing", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await expect(source.copy(file("missing/b.txt"))).rejects.toThrow(/\bnotFound:/);
    });

    // File move

    it("moves a file and updates the URI, basename, and parent", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const folder = directory("folder");
      folder.create();
      const target = FileSystem.createFile(`${folder.uri}renamed.txt`);
      await source.move(target);
      expect(source.uri).toBe(target.uri);
      expect(source.basename).toBe("renamed.txt");
      expect(source.parentUri).toBe(folder.uri);
      expect(source.exists).toBe(true);
      expect(await source.text()).toBe("alpha");
      expect(file("a.txt").exists).toBe(false);
    });

    it("moves a file into an existing directory as a child", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const folder = directory("folder");
      folder.create();
      await source.move(folder);
      expect(source.uri).toBe(`${folder.uri}a.txt`);
      expect(await source.text()).toBe("alpha");
    });

    it("keeps the source URI when a move is rejected", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const target = file("b.txt");
      await target.writeText("beta");
      await expect(source.move(target)).rejects.toThrow(/\balreadyExists:/);
      expect(source.uri).toBe(`${root.uri}a.txt`);
      expect(await source.text()).toBe("alpha");
      expect(await target.text()).toBe("beta");
    });

    it("replaces an existing file on move when overwrite is set", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const target = file("b.txt");
      await target.writeText("beta");
      await source.move(target, { overwrite: true });
      expect(source.uri).toBe(target.uri);
      expect(await target.text()).toBe("alpha");
      expect(file("a.txt").exists).toBe(false);
    });

    it("rejects moving a file onto itself or a missing directory", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await expect(source.move(file("a.txt"))).rejects.toThrow(/\binvalidArgument:/);
      await expect(source.move(directory("missing"))).rejects.toThrow(/\bnotFound:/);
      expect(source.uri).toBe(`${root.uri}a.txt`);
      expect(await source.text()).toBe("alpha");
    });

    it("rejects moving a missing file", async () => {
      await expect(file("missing.txt").move(file("b.txt"))).rejects.toThrow(/\bnotFound:/);
    });

    it("operates on the new location after a move through another object", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await source.move(file("b.txt"));
      await source.writeText("beta", { append: true });
      expect(await file("b.txt").text()).toBe("alphabeta");
      await source.remove();
      expect(file("b.txt").exists).toBe(false);
    });

    // File rename

    it("renames a file within its parent", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await source.rename("z.txt");
      expect(source.uri).toBe(`${root.uri}z.txt`);
      expect(source.basename).toBe("z.txt");
      expect(source.parentUri).toBe(root.uri);
      expect(await source.text()).toBe("alpha");
      expect(file("a.txt").exists).toBe(false);
    });

    it("percent-encodes a renamed Unicode name in the URI", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const name = "caf\u00e9 \u4e2d.txt";
      await source.rename(name);
      expect(source.basename).toBe(name);
      expect(source.uri).toBe(`${root.uri}${encodeURIComponent(name)}`);
      expect(await FileSystem.createFile(source.uri).text()).toBe("alpha");
    });

    it("rejects renaming onto an existing entry", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      await file("b.txt").writeText("beta");
      directory("folder").create();
      await expect(source.rename("b.txt")).rejects.toThrow(/\balreadyExists:/);
      await expect(source.rename("folder")).rejects.toThrow(/\bisADirectory:/);
      expect(source.uri).toBe(`${root.uri}a.txt`);
      expect(await file("b.txt").text()).toBe("beta");
    });

    for (const name of ["", ".", "..", "a/b"]) {
      it(`rejects renaming to the invalid name ${JSON.stringify(name)}`, async () => {
        const source = file("a.txt");
        await source.writeText("alpha");
        await expect(source.rename(name)).rejects.toThrow(/\binvalidPath:/);
        expect(source.uri).toBe(`${root.uri}a.txt`);
      });
    }

    it("rejects renaming a missing file", async () => {
      await expect(file("missing.txt").rename("b.txt")).rejects.toThrow(/\bnotFound:/);
    });

    it("rejects the app bundle as a relocation target", async () => {
      const source = file("a.txt");
      await source.writeText("alpha");
      const bundleFile = FileSystem.createFile(`${FileSystem.bundleDirectory}harness-bundle.txt`);
      await expect(source.copy(bundleFile)).rejects.toThrow(/\bpermissionDenied:/);
      await expect(source.move(bundleFile)).rejects.toThrow(/\bpermissionDenied:/);
      expect(source.uri).toBe(`${root.uri}a.txt`);
    });
  });
});
