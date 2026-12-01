import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { Directory, File, FileSystem, FileSystemFactory } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

describe("FileSystemFactory", () => {
  it("exports the root as a FileSystemFactory", () => {
    expect(FileSystem).toBeInstanceOf(FileSystemFactory);
  });

  it("returns sandbox directory URIs with trailing slashes", () => {
    expect(FileSystem.cacheDirectory).toMatch(/^file:\/\/\/.+\/$/);
    expect(FileSystem.documentDirectory).toMatch(/^file:\/\/\/.+\/$/);
  });

  it("reports disk space in bytes", () => {
    const total = FileSystem.getTotalDiskSpace();
    const available = FileSystem.getAvailableDiskSpace();
    expect(Number.isFinite(total)).toBe(true);
    expect(Number.isFinite(available)).toBe(true);
    expect(total).toBeGreaterThan(0);
    expect(available).toBeGreaterThanOrEqual(0);
    expect(available).toBeLessThanOrEqual(total);
  });

  describe("findEntry", () => {
    const base = setupCacheRoot("harness-find-entry");
    let root: Directory;
    let sequence = 0;

    beforeEach(() => {
      root = FileSystem.createDirectory(`${base.uri}${++sequence}/`);
      root.create();
    });

    afterEach(async () => {
      await root.remove({ idempotent: true });
    });

    it("returns usable files and directories by their actual kind", async () => {
      const file = root.createFile("extensionless");
      await file.writeText("found");
      const directory = root.createDirectory("directory.txt");
      const foundFile = FileSystem.findEntry(file.uri);
      const foundDirectory = FileSystem.findEntry(directory.uri.replace(/\/$/, ""));
      expect(foundFile).toBeInstanceOf(File);
      expect(foundDirectory).toBeInstanceOf(Directory);

      if (!(foundFile instanceof File) || !(foundDirectory instanceof Directory)) {
        throw new Error("Expected a File and a Directory from findEntry");
      }

      expect(await foundFile.text()).toBe("found");
      expect(foundDirectory.uri).toBe(directory.uri);
      expect(await foundDirectory.list()).toEqual([]);
      expect(FileSystem.findEntry(FileSystem.bundleDirectory)).toBeInstanceOf(Directory);
    });

    it("returns undefined for missing entries and missing parents without creating them", () => {
      const missing = `${root.uri}missing`;
      expect(FileSystem.findEntry(missing)).toBeUndefined();
      expect(FileSystem.findEntry(`${missing}/`)).toBeUndefined();
      expect(FileSystem.findEntry(`${missing}/parent/child.txt`)).toBeUndefined();
      expect(FileSystem.createDirectory(`${missing}/`).exists).toBe(false);
      expect(() => FileSystem.entry(missing)).toThrow(/\bnotFound:/);
    });

    it("observes removal and a replacement with a different kind", async () => {
      const file = root.createFile("changing");
      expect(FileSystem.findEntry(file.uri)).toBeInstanceOf(File);
      await file.remove();
      expect(FileSystem.findEntry(file.uri)).toBeUndefined();
      const directory = root.createDirectory("changing");
      expect(FileSystem.findEntry(file.uri)).toBeInstanceOf(Directory);
      expect(FileSystem.findEntry(file.uri)?.uri).toBe(directory.uri);
    });

    it("preserves invalid URI and unsupported scheme errors", () => {
      for (const uri of [
        "/path/without/scheme",
        "file:///bad%escape",
        "file:///a%00b",
        "file:///a%2Fb",
        "file:///a\u0000b",
      ]) {
        expect(() => FileSystem.findEntry(uri)).toThrow(/\binvalidPath:/);
      }

      expect(() => FileSystem.findEntry("https://example.com/file")).toThrow(
        /\bunsupportedScheme:/,
      );
    });

    it("preserves notADirectory when a file occupies a parent path", () => {
      const parent = root.createFile("parent");
      expect(() => FileSystem.findEntry(`${parent.uri}/child`)).toThrow(/\bnotADirectory:/);
    });
  });
});
