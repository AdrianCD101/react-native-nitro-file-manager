import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

describe("Picked copy installation failures", () => {
  const backing = setupCacheRoot("harness-saf");
  const local = setupCacheRoot("harness-copy-failure");
  const faults = setupCacheRoot("harness-copy-faults");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }

    for (const entry of await backing.list()) {
      await entry.remove();
    }

    for (const entry of await local.list()) {
      await entry.remove();
    }
  });

  afterEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }
  });

  for (const action of ["fail", "suffix"]) {
    it(`retains the complete new copy and names it in the error when installation ${action}s`, async () => {
      const source = local.createFile("source.txt");
      await source.writeText("new contents");
      const target = tree.createFile("target.txt");
      await target.writeText("old contents");
      await faults.createFile("next-rename").writeText(action);
      const error = await rejection(source.copy(target, { overwrite: true }));
      const entries = await tree.list();
      expect(entries.length).toBe(1);
      const retained = entries[0];

      if (retained === undefined || retained.isDirectory) {
        throw new Error("Missing retained copy");
      }

      expect(await retained.text()).toBe("new contents");
      expect(error.message).toContain(retained.basename);
      expect(error.message).toContain("retained");
    });
  }

  for (const action of ["fail", "suffix"]) {
    it(`retains a complete new tree when installation ${action}s`, async () => {
      const source = local.createDirectory("source");
      await source.createDirectory("nested").createFile("new.txt").writeText("new tree");
      const old = tree.createDirectory("source");
      await old.createFile("old.txt").writeText("old tree");
      await faults.createFile("next-rename").writeText(action);
      const error = await rejection(source.copy(tree, { overwrite: true }));
      const entries = await tree.list();
      expect(entries.length).toBe(1);
      const retained = entries[0];

      if (retained === undefined || !retained.isDirectory) {
        throw new Error("Missing retained tree");
      }

      expect(error.message).toContain(retained.basename);
      const nested = (await retained.list())[0];

      if (nested === undefined || !nested.isDirectory) {
        throw new Error("Missing new nested folder");
      }

      expect(nested.basename).toBe("nested");
      const file = (await nested.list())[0];

      if (file === undefined || file.isDirectory) {
        throw new Error("Missing new tree content");
      }

      expect(await file.text()).toBe("new tree");
    });
  }

  for (const capability of ["rename", "delete"]) {
    it(`overwrites in place when the provider lacks ${capability} support`, async () => {
      const source = local.createFile("source.txt");
      await source.writeText("new contents");
      const target = tree.createFile("target.txt");
      await target.writeText("old contents");
      faults.createFile(`omit-${capability}`);
      await source.copy(target, { overwrite: true });
      expect(await target.text()).toBe("new contents");
      expect((await tree.list()).map((entry) => entry.basename)).toEqual(["target.txt"]);
    });
  }
});
