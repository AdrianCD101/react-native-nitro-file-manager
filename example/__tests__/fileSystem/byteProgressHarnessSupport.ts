import { expect } from "react-native-harness";
import { FileSystemError } from "react-native-nitro-file-manager";
import type {
  ByteProgress,
  File,
  FileSystemEntry,
  RelocationOptions,
} from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";

export type ObservedProgress = {
  // The digest, `fulfilled` for a copy, or the FileSystemError code the request rejected with.
  result: Promise<string>;
  events: Array<ByteProgress>;
  // Updates at settle and ms from the call to then; -1 before that.
  settled: { events: number; afterMs: number };
};

export type ProgressRequest = (options: {
  signal?: AbortSignal;
  onProgress: (progress: ByteProgress) => void;
}) => Promise<string>;

export function observeProgress(request: ProgressRequest, signal?: AbortSignal): ObservedProgress {
  const events: Array<ByteProgress> = [];
  const settled = { events: -1, afterMs: -1 };
  const start = Date.now();

  const result = (async () => {
    try {
      return await request({
        signal,
        onProgress: (progress) => {
          events.push({ bytesDone: progress.bytesDone, totalBytes: progress.totalBytes });
        },
      });
    } catch (error) {
      if (error instanceof FileSystemError) {
        return error.code;
      }

      throw error;
    } finally {
      settled.events = events.length;
      settled.afterMs = Date.now() - start;
    }
  })();

  return { result, events, settled };
}

export function observeHash(file: File, signal?: AbortSignal): ObservedProgress {
  return observeProgress((options) => file.hash("sha256", options), signal);
}

export function observeCopy(
  source: FileSystemEntry,
  to: FileSystemEntry,
  options?: RelocationOptions,
): ObservedProgress {
  return observeProgress((request) =>
    source.copy(to, { ...options, ...request }).then(() => "fulfilled"),
  );
}

// The hold sits after the first chunk, or before an empty source's commit.
export async function observeCancelledAtHold(request: ProgressRequest): Promise<ObservedProgress> {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextRequest(10_000);
  const observed = observeProgress(request, controller.signal);

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();
    expect(await observed.result).toBe("cancelled");
  } finally {
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();
    await observed.result;
  }

  return observed;
}

export function expectThrottledUpdates(
  observed: ObservedProgress,
  size: number,
  totalBytes: number | undefined,
): void {
  // Each check compares values, so a failure prints the updates that arrived.
  const bytes = observed.events.map((event) => event.bytesDone);
  expect(observed.events.map((event) => event.totalBytes)).toEqual(bytes.map(() => totalBytes));
  expect(bytes.filter((done) => done < 0 || done > size)).toEqual([]);
  expect(bytes).toEqual([...bytes].sort((a, b) => a - b));
  // Native updates are at least 100 ms apart bar the first and last; JS can only delay them.
  expect(bytes.length).toBeLessThanOrEqual(Math.floor(observed.settled.afterMs / 100) + 2);
}

// The last update, sent before the result, covers every byte.
export function expectFinalUpdate(observed: ObservedProgress, size: number): void {
  expect(observed.events.length).toBeGreaterThan(0);
  expect(observed.events.at(-1)?.bytesDone).toBe(size);
}

// A later native result reaches JS behind any queued callback, so awaiting one flushes them.
export async function expectNothingAfterSettle(
  observed: ObservedProgress,
  flush: File,
): Promise<void> {
  expect(observed.events.length).toBe(observed.settled.events);
  await flush.hash("md5");
  expect(observed.events.length).toBe(observed.settled.events);
}
