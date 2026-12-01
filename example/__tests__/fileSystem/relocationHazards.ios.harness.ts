import { describe, expect, it } from "react-native-harness";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";

describe("Relocation with an unreadable destination parent", () => {
  const base = setupCacheRoot("harness-relocation-unreadable-parent");

  for (const relocation of ["copy", "move"] as const) {
    it(`rejects ${relocation} before replacing the destination when resolving its parent fails`, async () => {
      const root = base.createDirectory(relocation);
      const source = root.createFile("source.txt");
      await source.writeText("original source");
      const parent = root.createDirectory("destination");
      const destination = parent.createFile("keep.txt");
      await destination.writeText("original destination");
      const sourceUri = source.uri;

      // The parent is still searchable, so the file is reachable but the hazard check cannot open the parent.
      FileSystemTestHooks.setCacheFolderReadable(parent.uri, false);

      try {
        const failure = await rejection(source[relocation](destination, { overwrite: true }));
        expect(failure.code).toBe("permissionDenied");
        // The write would refuse too; the message shows the parent lookup refused first.
        expect(failure.message).toContain("Resolve parent folder");
      } finally {
        FileSystemTestHooks.setCacheFolderReadable(parent.uri, true);
      }

      expect(source.uri).toBe(sourceUri);
      expect(await source.text()).toBe("original source");
      expect(await destination.text()).toBe("original destination");
      expect((await parent.list()).map((entry) => entry.basename)).toEqual(["keep.txt"]);
    });
  }
});
