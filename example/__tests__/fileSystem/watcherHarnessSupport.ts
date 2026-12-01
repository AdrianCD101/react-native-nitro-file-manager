import { afterEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type {
  Directory,
  File,
  FileSystemEntry,
  WatchEvent,
  WatchEventType,
  WatchOptions,
  WatchSubscription,
} from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

export const EVENT_WAIT = { timeout: 8000 };

/** Whether an event of this type arrived for this URI. */
export function has(events: Array<WatchEvent>, type: WatchEventType, uri: string): boolean {
  return events.some((event) => event.type === type && event.target.uri === uri);
}

/**
 * A cache directory, cleared before the suite, plus `watch` subscriptions removed after each test. Call it once
 * inside a `describe`. `next()` numbers entry names, so every name in the suite is unique.
 */
export function setupWatchRoot() {
  const root = setupCacheRoot("harness-watch");
  const open: Array<WatchSubscription> = [];
  let sequence = 0;
  const next = () => ++sequence;

  afterEach(() => {
    for (const subscription of open.splice(0)) {
      subscription.remove();
    }
  });

  function nextDirectory(): Directory {
    const directory = FileSystem.createDirectory(`${root.uri}d${next()}/`);
    directory.create();

    return directory;
  }

  function nextFile(): File {
    const file = FileSystem.createFile(`${root.uri}f${next()}.txt`);
    file.create();

    return file;
  }

  function watch(entry: FileSystemEntry, options?: WatchOptions) {
    const events: Array<WatchEvent> = [];
    const subscription = entry.watch((event) => events.push(event), options);
    open.push(subscription);

    return { events, subscription };
  }

  return { root, next, nextDirectory, nextFile, watch };
}
