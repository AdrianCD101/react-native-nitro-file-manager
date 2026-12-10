import { describe, it, expect, waitFor } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { thrown } from "../harnessSupport";
import { EVENT_WAIT, has, setupWatchRoot } from "./watcherHarnessSupport";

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
      const assets = FileSystem.directory(FileSystem.bundleDirectory);
      expect(thrown(() => assets.watch(() => {})).code).toBe("unsupportedScheme");
    });
  });
});
