import { Platform } from "react-native";
import { describe, it, expect } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { thrown, setupCacheRoot } from "../harnessSupport";

/** `touch` and `noBackupDirectory`. Android sets modification times in whole seconds. */
const isAndroid = Platform.OS === "android";

describe("housekeeping", () => {
  const root = setupCacheRoot("harness-housekeeping");

  describe("touch", () => {
    it("sets the modification time of a file and a directory", async () => {
      const file = root.createFile("touched.txt");
      await file.writeText("x");
      const target = Date.UTC(2020, 0, 2, 3, 4, 5);
      file.touch(target);
      expect(file.modificationTime).toBe(target);
      const directory = root.createDirectory("touched-dir");
      directory.touch(target);
      expect(directory.modificationTime).toBe(target);
    });

    it("defaults to now", async () => {
      const file = root.createFile("now.txt");
      await file.writeText("x");
      file.touch(Date.UTC(2001, 0, 1));
      const before = Date.now();
      file.touch();
      const after = Date.now();
      // Android keeps whole seconds, so allow the truncation.
      expect(file.modificationTime).toBeGreaterThanOrEqual(before - 1000);
      expect(file.modificationTime).toBeLessThanOrEqual(after + 1000);
    });

    it("sets no creation time, except that iOS keeps it no later than the new time", async () => {
      const file = root.createFile("created.txt");
      await file.writeText("x");
      const created = file.creationTime;
      // Android reports no creation time (ADR 0029).
      expect(created === undefined).toBe(isAndroid);

      file.touch(Date.now() + 60_000);
      expect(file.creationTime).toBe(created);

      // The iOS kernel moves the creation time back to a modification time before it.
      const earlier = Date.UTC(2001, 0, 1);
      file.touch(earlier);
      expect(file.creationTime).toBe(isAndroid ? undefined : earlier);
    });

    it("throws notFound for a missing entry and creates nothing", () => {
      const missing = FileSystem.createFile(`${root.uri}missing.txt`);
      expect(thrown(() => missing.touch()).code).toBe("notFound");
      expect(missing.exists).toBe(false);
    });
  });

  describe("noBackupDirectory", () => {
    it("is an existing app-private directory that both platforms exclude from backups", async () => {
      const uri = FileSystem.noBackupDirectory;
      expect(uri).toMatch(/^file:\/\/\/.+\/$/);
      const directory = FileSystem.createDirectory(uri);
      expect(directory.exists).toBe(true);
      const file = directory.createFile(`harness-${Date.now()}.txt`);
      await file.writeText("never backed up");
      expect(await file.text()).toBe("never backed up");
      await file.remove();

      if (isAndroid) {
        expect(uri).toContain("/no_backup/");
      } else {
        expect(uri).toContain("/Library/NoBackup/");
      }
    });
  });
});
