import { Platform } from "react-native";
import { describe, it, expect } from "react-native-harness";
import { FileSystem, Paths } from "react-native-nitro-file-manager";

import { rejection } from "../harnessSupport";
import { NAMES, setupUnicodeRoot } from "./unicodeHarnessSupport";

/**
 * Shared Unicode path suite for both runners (Phase 4 hardening).
 *
 * Names are written as escapes so the source stays ASCII. Every URI this library
 * produces percent-encodes UTF-8 with the RFC 3986 path set, so `Paths.join`
 * must predict the `uri` of a created entry exactly and `basename` must decode
 * back to the original code points, including combining marks in the spelling
 * they were given.
 *
 * Name length limit: 255 UTF-8 bytes on ext4, 255 UTF-16 code units on APFS. Both report
 * `ENAMETOOLONG` as `invalidPath` when the entry object is created.
 */
const isAndroid = Platform.OS === "android";

const RESERVED = [
  "100% sure.txt",
  "a+b.txt",
  "q?mark.txt",
  "hash#tag.txt",
  "it's [ok] (v2).txt",
  "semi;colon.txt",
];

const FOLDER_CYRILLIC = "\u043f\u0430\u043f\u043a\u0430";

const FOLDER_CJK_EMOJI = "\u5b50\u76ee\u5f55 \ud83d\udcc1";

const FOLDER_WORK = "\u0420\u0430\u0431\u043e\u0442\u0430 \ud83d\udcbc";

const EARTH = "\ud83c\udf0d";

/** Japanese greeting, an emoji, accented Latin, and Arabic. */
const CONTENT = `\u3053\u3093\u306b\u3061\u306f ${EARTH} \u00e9\u00e8\u00ea \u0645\u0631\u062d\u0628\u0627`;

describe("Unicode paths", () => {
  const { nextDirectory } = setupUnicodeRoot();

  for (const [label, name] of Object.entries(NAMES)) {
    it(`round-trips a ${label} file name through uri, basename, entry, and list`, async () => {
      const directory = nextDirectory();
      const file = directory.createFile(name);
      expect(file.exists).toBe(true);
      expect(file.basename).toBe(name);
      expect(file.uri).toBe(Paths.join(directory, name));
      expect(Paths.basename(file)).toBe(name);
      expect(Paths.dirname(file)).toBe(directory.uri);
      expect(file.parentUri).toBe(directory.uri);

      await file.writeText(CONTENT);
      const reopened = FileSystem.entry(file.uri);
      expect(reopened.isDirectory).toBe(false);
      expect(reopened.basename).toBe(name);
      expect(await FileSystem.createFile(file.uri).text()).toBe(CONTENT);
      expect(reopened.info().size).toBe(file.size);

      const listed = await directory.list();
      expect(listed.map((entry) => entry.basename)).toEqual([name]);
      expect(listed[0].uri).toBe(file.uri);
    });
  }

  it("nests Unicode directories and reports parents and relative paths through them", async () => {
    const outer = nextDirectory().createDirectory(FOLDER_CYRILLIC);
    const inner = outer.createDirectory(FOLDER_CJK_EMOJI);
    expect(outer.exists).toBe(true);
    expect(inner.exists).toBe(true);
    expect(inner.parentUri).toBe(outer.uri);
    expect(inner.basename).toBe(FOLDER_CJK_EMOJI);

    const file = inner.createFile(NAMES.latinNfc);
    await file.writeText("nested");
    expect(file.uri).toBe(Paths.join(outer, FOLDER_CJK_EMOJI, NAMES.latinNfc));
    expect(Paths.relative(outer, file)).toBe(`${FOLDER_CJK_EMOJI}/${NAMES.latinNfc}`);
    expect(Paths.dirname(Paths.dirname(file))).toBe(outer.uri);

    const viaFactory = FileSystem.createDirectory(file.parentUri!);
    const listed = await viaFactory.list();
    expect(listed.map((entry) => entry.basename)).toEqual([NAMES.latinNfc]);
    expect(await FileSystem.createFile(listed[0].uri).text()).toBe("nested");

    const outerListing = await outer.list();
    expect(outerListing.length).toBe(1);
    expect(outerListing[0].isDirectory).toBe(true);
    expect(outerListing[0].basename).toBe(FOLDER_CJK_EMOJI);
  });

  it("preserves the normalization form of a name as given", async () => {
    const nfc = nextDirectory().createFile(NAMES.latinNfc);
    const nfd = nextDirectory().createFile(NAMES.latinNfd);
    expect(nfc.basename).toBe(NAMES.latinNfc);
    expect(nfd.basename).toBe(NAMES.latinNfd);
    expect(nfc.basename).not.toBe(nfd.basename);
    expect(nfc.basename.normalize("NFC")).toBe(nfd.basename.normalize("NFC"));
    const listedNfc = await FileSystem.createDirectory(nfc.parentUri!).list();
    const listedNfd = await FileSystem.createDirectory(nfd.parentUri!).list();
    expect(listedNfc[0].basename).toBe(NAMES.latinNfc);
    expect(listedNfd[0].basename).toBe(NAMES.latinNfd);
  });

  it("encodes URI-reserved characters in names and decodes them once", async () => {
    const directory = nextDirectory();

    for (const name of RESERVED) {
      const file = directory.createFile(name);
      expect(file.basename).toBe(name);
      expect(file.uri).toBe(Paths.join(directory, name));
      expect(file.uri.includes("#")).toBe(false);
      expect(file.uri.includes("?")).toBe(false);
      await file.writeText(name);
      expect(await FileSystem.createFile(file.uri).text()).toBe(name);
      expect(FileSystem.entry(file.uri).basename).toBe(name);
    }

    const listed = await directory.list();
    expect(listed.map((entry) => entry.basename).sort()).toEqual([...RESERVED].sort());
  });

  it("keeps a literal percent sign distinct from an escape", () => {
    const directory = nextDirectory();
    const literal = directory.createFile("50%25.txt");
    const encoded = FileSystem.createFile(`${directory.uri}50%2525.txt`);
    expect(literal.basename).toBe("50%25.txt");
    expect(encoded.basename).toBe("50%25.txt");
    expect(encoded.uri).toBe(literal.uri);
    expect(encoded.exists).toBe(true);
    const plain = FileSystem.createFile(`${directory.uri}50%25.txt`);
    expect(plain.basename).toBe("50%.txt");
    expect(plain.exists).toBe(false);
  });

  it("renames between Unicode names and updates the URI", async () => {
    const directory = nextDirectory();
    const file = directory.createFile(NAMES.cjk);
    await file.writeText("rename me");
    await file.rename(NAMES.arabic);
    expect(file.basename).toBe(NAMES.arabic);
    expect(file.uri).toBe(Paths.join(directory, NAMES.arabic));
    expect(FileSystem.createFile(Paths.join(directory, NAMES.cjk)).exists).toBe(false);
    expect(await FileSystem.createFile(file.uri).text()).toBe("rename me");
    await file.rename(NAMES.emoji);
    expect(file.basename).toBe(NAMES.emoji);
    expect((await directory.list()).map((entry) => entry.basename)).toEqual([NAMES.emoji]);
  });

  it("copies and moves into Unicode directories with Unicode names", async () => {
    const directory = nextDirectory();
    const source = directory.createFile(NAMES.thai);
    await source.writeText("relocate");
    const target = directory.createDirectory(FOLDER_WORK);

    await source.copy(target);
    const copied = FileSystem.createFile(Paths.join(target, NAMES.thai));
    expect(copied.exists).toBe(true);
    expect(await copied.text()).toBe("relocate");
    expect(source.exists).toBe(true);

    const explicit = FileSystem.createFile(Paths.join(target, NAMES.devanagari));
    await source.move(explicit);
    expect(source.uri).toBe(explicit.uri);
    expect(source.basename).toBe(NAMES.devanagari);
    expect(FileSystem.createFile(Paths.join(directory, NAMES.thai)).exists).toBe(false);
    expect(await explicit.text()).toBe("relocate");

    const listed = await target.list();
    expect(listed.map((entry) => entry.basename).sort()).toEqual(
      [NAMES.thai, NAMES.devanagari].sort(),
    );
  });

  it("copies a Unicode directory tree and lists the same names at the destination", async () => {
    const directory = nextDirectory();
    const tree = directory.createDirectory(NAMES.cyrillicGreek);
    const leaf = tree.createDirectory(NAMES.emoji);
    await leaf.createFile(NAMES.cjk).writeText("deep");
    await tree.createFile(NAMES.arabic).writeText("shallow");
    const destination = FileSystem.createDirectory(Paths.join(directory, "copy \u00e9\u00e8/"));
    await tree.copy(destination);
    expect(destination.exists).toBe(true);
    const names = (await destination.list()).map((entry) => entry.basename).sort();
    expect(names).toEqual([NAMES.emoji, NAMES.arabic].sort());
    expect(
      await FileSystem.createFile(Paths.join(destination, NAMES.emoji, NAMES.cjk)).text(),
    ).toBe("deep");
  });

  it("opens handles and streams on Unicode paths", async () => {
    const directory = nextDirectory().createDirectory(NAMES.devanagari);
    const file = directory.createFile(NAMES.emoji);
    // UTF-8 for the earth emoji followed by a newline.
    const bytes = new Uint8Array([0xf0, 0x9f, 0x8c, 0x8d, 0x0a]);
    const handle = file.open("readWrite");

    try {
      handle.writeBytes(bytes.buffer);
      handle.seek(0);
      expect(Array.from(new Uint8Array(handle.readBytes(5)))).toEqual(Array.from(bytes));
    } finally {
      handle.close();
    }

    expect(await file.text()).toBe(`${EARTH}\n`);

    let total = 0;
    await file.readableStream().pipeTo(
      new WritableStream<Uint8Array>({
        write(chunk) {
          total += chunk.byteLength;
        },
      }),
    );
    expect(total).toBe(5);

    const writer = file.writableStream().getWriter();
    await writer.write(new TextEncoder().encode(CONTENT));
    await writer.close();
    expect(await file.text()).toBe(CONTENT);
    expect(await file.hash("sha256")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("measures Unicode names and content in UTF-8 bytes", async () => {
    const directory = nextDirectory();
    const file = directory.createFile(NAMES.emoji);
    await file.writeText(CONTENT);
    expect(file.size).toBe(new TextEncoder().encode(CONTENT).byteLength);
    expect(CONTENT.length).not.toBe(file.size);
  });

  it("enforces the platform name length limit as invalidPath", async () => {
    const directory = nextDirectory();
    // Platform split (see header): ext4 counts UTF-8 bytes, APFS counts UTF-16 code units.
    const fits = isAndroid ? `${EARTH.repeat(63)}abc` : `${EARTH.repeat(127)}a`;
    const tooLong = isAndroid ? `${EARTH.repeat(63)}abcd` : EARTH.repeat(128);
    expect(isAndroid ? new TextEncoder().encode(fits).byteLength : fits.length).toBe(255);
    expect(isAndroid ? new TextEncoder().encode(tooLong).byteLength : tooLong.length).toBe(256);

    for (const name of ["a".repeat(255), fits]) {
      const file = directory.createFile(name);
      expect(file.exists).toBe(true);
      expect(file.basename).toBe(name);
      await file.writeText("max");
    }

    expect((await directory.list()).map((entry) => entry.basename).sort()).toEqual(
      ["a".repeat(255), fits].sort(),
    );

    // Both platforms read metadata when the object is created and surface ENAMETOOLONG there.
    for (const name of ["a".repeat(256), tooLong]) {
      expect(() => FileSystem.createFile(Paths.join(directory, name))).toThrow(/\binvalidPath:/);
      expect(() => FileSystem.createDirectory(Paths.join(directory, name))).toThrow(
        /\binvalidPath:/,
      );
      expect(() => FileSystem.entry(Paths.join(directory, name))).toThrow(/\binvalidPath:/);
      expect(() => directory.createFile(name)).toThrow(/\binvalidPath:/);
      expect(() => directory.createDirectory(name)).toThrow(/\binvalidPath:/);
    }

    const renamed = directory.createFile("rename-me.txt");
    expect((await rejection(renamed.rename(tooLong))).code).toBe("invalidPath");
    expect(renamed.basename).toBe("rename-me.txt");
  });

  it("rejects a name that contains a path separator or NUL regardless of script", async () => {
    const directory = nextDirectory();
    expect(() => directory.createFile("\u4e2d/\u6587.txt")).toThrow(/\binvalidPath:/);
    expect(() => directory.createFile("caf\u00e9\u0000.txt")).toThrow(/\binvalidPath:/);
    const file = directory.createFile(NAMES.latinNfc);
    expect((await rejection(file.rename("\u0444\u0430\u0439\u043b/\u0430"))).code).toBe(
      "invalidPath",
    );
    expect((await rejection(file.rename("\u0444\u0430\u0439\u043b\u0000"))).code).toBe(
      "invalidPath",
    );
    expect(file.basename).toBe(NAMES.latinNfc);
  });
});
