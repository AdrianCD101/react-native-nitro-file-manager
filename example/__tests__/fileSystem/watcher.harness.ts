import { describe, it, expect, waitFor } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { WatchEvent, WatchEventType } from "react-native-nitro-file-manager";

import { thrown } from "../harnessSupport";
import { EVENT_WAIT, has, setupWatchRoot } from "./watcherHarnessSupport";

/**
 * Shared watcher suite (Phase 6). Event timing belongs to the OS, so the suite
 * collects events and waits for predicates instead of asserting exact sequences.
 * Child content changes and paired renames are reported on Android only.
 */

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Long enough for a debounced event to have arrived if one was going to. */
const QUIET_MS = 700;

const count = (events: Array<WatchEvent>, type: WatchEventType, uri: string) =>
  events.filter((event) => event.type === type && event.target.uri === uri).length;

describe("FileSystemEntry.watch", () => {
  const { root, next, nextDirectory, nextFile, watch } = setupWatchRoot();

  describe("files", () => {
    it("reports modified after a write and keeps the subscription active", async () => {
      const file = nextFile();
      const { events, subscription } = watch(file);
      await file.writeText("changed");
      await waitFor(() => expect(has(events, "modified", file.uri)).toBe(true), EVENT_WAIT);
      const event = events.find((candidate) => candidate.type === "modified");
      expect(event?.target.isDirectory).toBe(false);
      expect(event?.newTarget).toBeUndefined();
      expect(subscription.isActive).toBe(true);
    });

    it("reports deleted for the watched file and then stops", async () => {
      const file = nextFile();
      const { events, subscription } = watch(file);
      await file.remove();
      await waitFor(() => expect(has(events, "deleted", file.uri)).toBe(true), EVENT_WAIT);
      await waitFor(() => expect(subscription.isActive).toBe(false), EVENT_WAIT);
      subscription.remove();
      expect(subscription.isActive).toBe(false);
    });

    it("reports renamed with the old URI for the watched file and then stops", async () => {
      const file = nextFile();
      const original = file.uri;
      const { events, subscription } = watch(file);
      await file.rename(`renamed-${next()}.txt`);
      await waitFor(() => expect(has(events, "renamed", original)).toBe(true), EVENT_WAIT);
      await waitFor(() => expect(subscription.isActive).toBe(false), EVENT_WAIT);
    });

    it("stops even when the terminal event type is filtered out", async () => {
      const file = nextFile();
      const { events, subscription } = watch(file, { events: ["modified"] });
      await file.remove();
      await waitFor(() => expect(subscription.isActive).toBe(false), EVENT_WAIT);
      expect(has(events, "deleted", file.uri)).toBe(false);
    });
  });

  describe("directories", () => {
    it("reports created children with the right kind", async () => {
      const directory = nextDirectory();
      const { events } = watch(directory);
      const child = directory.createFile("a.txt");
      const sub = directory.createDirectory("sub");
      await waitFor(() => expect(has(events, "created", child.uri)).toBe(true), EVENT_WAIT);
      await waitFor(() => expect(has(events, "created", sub.uri)).toBe(true), EVENT_WAIT);
      expect(events.find((event) => event.target.uri === child.uri)?.target.isDirectory).toBe(
        false,
      );
      expect(events.find((event) => event.target.uri === sub.uri)?.target.isDirectory).toBe(true);
    });

    it("reports deleted children", async () => {
      const directory = nextDirectory();
      const child = directory.createFile("a.txt");
      const { events } = watch(directory);
      await child.remove();
      await waitFor(() => expect(has(events, "deleted", child.uri)).toBe(true), EVENT_WAIT);
    });

    it("does not report changes inside subdirectories", async () => {
      const directory = nextDirectory();
      const sub = directory.createDirectory("sub");
      const { events } = watch(directory, { debounceMs: 0 });
      const deep = sub.createFile("deep.txt");
      await deep.writeText("x");
      await sleep(QUIET_MS);
      expect(events.some((event) => event.target.uri === deep.uri)).toBe(false);
    });

    it("reports deleted for the watched directory and then stops", async () => {
      const directory = nextDirectory();
      directory.createFile("a.txt");
      const { events, subscription } = watch(directory);
      await directory.remove();
      await waitFor(() => expect(has(events, "deleted", directory.uri)).toBe(true), EVENT_WAIT);
      await waitFor(() => expect(subscription.isActive).toBe(false), EVENT_WAIT);
    });

    it("reports renamed for the watched directory and then stops", async () => {
      const directory = nextDirectory();
      const original = directory.uri;
      const { events, subscription } = watch(directory);
      await directory.rename(`moved-${next()}`);
      await waitFor(() => expect(has(events, "renamed", original)).toBe(true), EVENT_WAIT);
      await waitFor(() => expect(subscription.isActive).toBe(false), EVENT_WAIT);
    });
  });

  describe("subscriptions", () => {
    it("stops delivering after remove()", async () => {
      const file = nextFile();
      const { events, subscription } = watch(file, { debounceMs: 0 });
      subscription.remove();
      expect(subscription.isActive).toBe(false);
      await file.writeText("changed");
      await sleep(QUIET_MS);
      expect(events).toHaveLength(0);
    });

    it("keeps independent subscriptions independent", async () => {
      const file = nextFile();
      const first = watch(file, { debounceMs: 0 });
      const second = watch(file, { debounceMs: 0 });
      first.subscription.remove();
      await file.writeText("changed");
      await waitFor(() => expect(has(second.events, "modified", file.uri)).toBe(true), EVENT_WAIT);
      expect(first.events).toHaveLength(0);
      expect(second.subscription.isActive).toBe(true);
    });

    it("coalesces rapid writes within the debounce window", async () => {
      const file = nextFile();
      const { events } = watch(file, { debounceMs: 1000 });

      for (let index = 0; index < 5; index++) {
        await file.writeText(`write ${index}`);
      }

      await waitFor(() => expect(has(events, "modified", file.uri)).toBe(true), EVENT_WAIT);
      await sleep(1200);
      expect(count(events, "modified", file.uri)).toBe(1);
    });

    it("delivers filtered types only", async () => {
      const directory = nextDirectory();
      const existing = directory.createFile("existing.txt");
      const { events } = watch(directory, { events: ["deleted"] });
      const created = directory.createFile("a.txt");
      await created.writeText("x");
      await existing.remove();
      await waitFor(() => expect(has(events, "deleted", existing.uri)).toBe(true), EVENT_WAIT);
      expect(events.every((event) => event.type === "deleted")).toBe(true);
    });

    it("exposes usable target objects", async () => {
      const directory = nextDirectory();
      const { events } = watch(directory);
      const child = directory.createFile("a.txt");
      await child.writeText("hello");
      await waitFor(() => expect(has(events, "created", child.uri)).toBe(true), EVENT_WAIT);
      const target = events.find((event) => event.target.uri === child.uri)?.target;
      expect(target?.isDirectory).toBe(false);
      expect(target?.exists).toBe(true);
      expect(target?.basename).toBe("a.txt");
    });
  });

  describe("failures", () => {
    it("throws notFound for a missing entry", () => {
      const file = FileSystem.createFile(`${root.uri}missing-${next()}.txt`);
      expect(thrown(() => file.watch(() => {})).code).toBe("notFound");
      const directory = FileSystem.createDirectory(`${root.uri}missing-${next()}/`);
      expect(thrown(() => directory.watch(() => {})).code).toBe("notFound");
    });
  });
});
