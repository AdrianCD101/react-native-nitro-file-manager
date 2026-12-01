import { describe, it, expect, waitFor } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { thrown } from "../harnessSupport";
import { EVENT_WAIT, has, setupWatchRoot } from "./watcherHarnessSupport";

/**
 * Android only: a directory watch reports a child's content change and pairs a move inside it
 * into one `renamed` event. `asset://` entries cannot be watched.
 */
describe("FileSystemEntry.watch", () => {
  const { nextDirectory, watch } = setupWatchRoot();

  describe("directories", () => {
    it("reports a modified child", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const { events } = watch(directory);
      await child.writeText("changed");
      await waitFor(() => expect(has(events, "modified", child.uri)).toBe(true), EVENT_WAIT);
    });

    it("pairs a move inside the directory into one renamed event with newTarget", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const from = child.uri;
      const { events } = watch(directory);
      await child.rename("b.txt");
      await waitFor(() => expect(has(events, "renamed", from)).toBe(true), EVENT_WAIT);
      const event = events.find((candidate) => candidate.type === "renamed");
      expect(event?.newTarget?.uri).toBe(`${directory.uri}b.txt`);
      expect(event?.newTarget?.isDirectory).toBe(false);
    });
  });

  describe("failures", () => {
    it("rejects asset:// entries with unsupportedScheme", () => {
      const assets = FileSystem.createDirectory(FileSystem.bundleDirectory);
      expect(thrown(() => assets.watch(() => {})).code).toBe("unsupportedScheme");
    });
  });
});
