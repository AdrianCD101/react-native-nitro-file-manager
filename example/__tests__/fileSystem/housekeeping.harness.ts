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

    it("throws notFound for a missing entry and creates nothing", () => {
      const missing = FileSystem.file(`${root.uri}missing.txt`);
      expect(thrown(() => missing.touch()).code).toBe("notFound");
      expect(missing.exists).toBe(false);
    });

    it("throws invalidArgument for a time outside 1970 to the latest Date and keeps the old time", async () => {
      // Date.parse of a malformed string gives NaN; iOS used to crash and Android set 1970.
      const file = root.createFile("bad-time.txt");
      await file.writeText("x");
      const directory = root.createDirectory("bad-time-dir");
      const kept = Date.UTC(2020, 0, 2, 3, 4, 5);

      for (const entry of [file, directory]) {
        entry.touch(kept);

        for (const time of [Number.NaN, Infinity, -Infinity, -1, 8.64e15 + 1]) {
          expect(thrown(() => entry.touch(time)).code).toBe("invalidArgument");
        }

        expect(entry.modificationTime).toBe(kept);
      }
    });
  });

  describe("noBackupDirectory", () => {
    it("is an existing app-private directory that both platforms exclude from backups", async () => {
      const uri = FileSystem.noBackupDirectory;
      expect(uri).toMatch(/^file:\/\/\/.+\/$/);
      const directory = FileSystem.directory(uri);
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
