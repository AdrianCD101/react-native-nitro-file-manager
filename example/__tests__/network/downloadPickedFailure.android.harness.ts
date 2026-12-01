import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { BASE, expectFixture } from "./networkHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const SIZE = 200_000;

describe("Picked download installation failures", () => {
  const backing = setupCacheRoot("harness-saf");
  const faults = setupCacheRoot("harness-copy-faults");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }

    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  afterEach(async () => {
    for (const entry of await faults.list()) {
      await entry.remove();
    }
  });

  // The old document is deleted before the completed download is renamed into its place, so a
  // failed rename must leave the download in the folder and name it in the error.
  for (const action of ["fail", "suffix"]) {
    it(`retains the complete download and names it in the error when installation ${action}s`, async () => {
      const target = tree.createFile("target.bin");
      await target.writeText("old contents");
      await faults.createFile("next-rename").writeText(action);

      const error = await rejection(
        Network.download(`${BASE}/fixture/${SIZE}`, target, { overwrite: true }),
      );

      const entries = await tree.list();
      expect(entries.length).toBe(1);
      const retained = entries[0];

      if (retained === undefined || retained.isDirectory) {
        throw new Error("Missing retained download");
      }

      await expectFixture(retained, SIZE);
      expect(error.message).toContain(retained.basename);
      expect(error.message).toContain("retained");
    });
  }
});
