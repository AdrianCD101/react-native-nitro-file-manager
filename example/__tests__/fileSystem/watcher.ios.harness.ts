import { describe, it, expect, waitFor } from "react-native-harness";

import { EVENT_WAIT, has, setupWatchRoot } from "./watcherHarnessSupport";

/**
 * iOS only: a directory watch diffs listings by name, so it reports a move inside the directory
 * as a delete and a create, and a write to a child changes no listing (ADR-0029).
 */
describe("FileSystemEntry.watch", () => {
  const { nextDirectory, watch } = setupWatchRoot();

  describe("directories", () => {
    it("reports a move inside the directory as deleted then created", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const from = child.uri;
      const to = `${directory.uri}b.txt`;
      const { events } = watch(directory);
      await child.rename("b.txt");
      await waitFor(() => expect(has(events, "created", to)).toBe(true), EVENT_WAIT);

      const deleted = events.findIndex(
        (event) => event.type === "deleted" && event.target.uri === from,
      );

      const created = events.findIndex(
        (event) => event.type === "created" && event.target.uri === to,
      );

      expect(deleted).toBeGreaterThanOrEqual(0);
      expect(created).toBeGreaterThan(deleted);
      expect(events.some((event) => event.newTarget !== undefined)).toBe(false);
    });

    it("reports no modified child for a write to an immediate child", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const marker = `${directory.uri}marker.txt`;
      const { events } = watch(directory);
      await child.writeText("changed");
      // An event for a later change shows that the watch has delivered what came before it.
      directory.createFile("marker.txt");
      await waitFor(() => expect(has(events, "created", marker)).toBe(true), EVENT_WAIT);
      expect(events.some((event) => event.target.uri === child.uri)).toBe(false);
      expect(await child.text()).toBe("changed");
    });
  });
});
