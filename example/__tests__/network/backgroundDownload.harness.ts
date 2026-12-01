import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { File, FileSystem, Network } from "react-native-nitro-file-manager";
import type { ByteProgress, Directory } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  backgroundId,
  parked,
  parkedWithNoWaiter,
  recordOf,
  releaseHolds,
  stored,
} from "./backgroundDownloadSupport";
import { RequestHeadersSchema } from "./fixtureServerSchemas";
import {
  abortedSignal,
  BASE,
  expectFixture,
  namesIn,
  partialsIn,
  recordId,
  recorded,
} from "./networkHarnessSupport";

/** Several 64 KiB chunks, so a download is still running when a test looks at it. */
const SIZE = 2 * 1024 * 1024;

/** Larger than one 64 KiB chunk. */
const SMALL_SIZE = 70_000;

/** The fixture server waits this long per 64 KiB chunk. */
const SLOW = "slow=20";

describe("Network background downloads", () => {
  const root = setupCacheRoot("harness-background");
  let sequence = 0;

  /** A folder of its own for one test, so leftovers are easy to see. */
  function nextDirectory(): Directory {
    sequence += 1;

    return root.createDirectory(`dir-${sequence}`);
  }

  /** A file location in a fresh folder that does not exist yet. */
  function nextFile(folder: Directory = nextDirectory()): File {
    return FileSystem.createFile(`${folder.uri}file.bin`);
  }

  beforeEach(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  afterEach(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  // Support

  it("reports support on iOS and on Android API 34 and later", () => {
    const expected = Platform.OS === "ios" || Number(Platform.Version) >= 34;
    expect(Network.supportsBackgroundDownloads).toBe(expected);
  });

  // Destinations and placement

  it("downloads to a File and matches the fixture digest", async () => {
    const folder = nextDirectory();
    const destination = nextFile(folder);
    const id = backgroundId("file");

    const result = await Network.backgroundDownload(`${BASE}/fixture/${SIZE + 17}`, destination, {
      id,
    });

    expect(result).toBeInstanceOf(File);
    expect(result.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE + 17);
    expect(await namesIn(folder)).toEqual(["file.bin"]);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("downloads into a Directory under the reply's name and matches the fixture digest", async () => {
    const folder = nextDirectory();
    const id = backgroundId("directory");

    const result = await Network.backgroundDownload(`${BASE}/fixture/${SIZE}/movie.bin`, folder, {
      id,
      allowMetered: true,
    });

    expect(result.basename).toBe("movie.bin");
    expect(result.parentUri).toBe(folder.uri);
    await expectFixture(result, SIZE);
    expect(await namesIn(folder)).toEqual(["movie.bin"]);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("sends custom headers", async () => {
    const destination = nextFile();

    await Network.backgroundDownload(`${BASE}/echo-headers`, destination, {
      id: backgroundId("headers"),
      headers: { Authorization: "Bearer token-123", "X-Test": "value" },
    });

    const headers = parse(RequestHeadersSchema, JSON.parse(await destination.text()));
    expect(headers.authorization).toBe("Bearer token-123");
    expect(headers["x-test"]).toBe("value");
  });

  it("sends no cookie of the app's shared store, as download sends none", async () => {
    // fetch stores the cookie in the app's shared cookie store for the fixture server's host.
    await fetch(`${BASE}/set-cookie`);

    try {
      const echoed = parse(
        RequestHeadersSchema,
        await (await fetch(`${BASE}/echo-headers`)).json(),
      );

      const kept = String(echoed.cookie ?? "").includes("nfm-test=1");
      console.log(`shared cookie store kept the fixture cookie: ${kept}`);

      // The background session would read this store; the check proves nothing without it.
      if (Platform.OS === "ios") {
        expect(kept).toBe(true);
      }

      const foreground = nextFile();
      const background = nextFile();
      await Network.download(`${BASE}/echo-headers`, foreground);

      await Network.backgroundDownload(`${BASE}/echo-headers`, background, {
        id: backgroundId("cookie"),
      });

      for (const file of [foreground, background]) {
        const headers = parse(RequestHeadersSchema, JSON.parse(await file.text()));
        expect(headers.cookie).toBeUndefined();
      }
    } finally {
      await fetch(`${BASE}/set-cookie?clear=1`);
    }
  });

  it("reports progress in order and a final update before it resolves", async () => {
    const updates: Array<ByteProgress> = [];
    let resolved = false;
    let finalBeforeResolve = false;

    await Network.backgroundDownload(`${BASE}/fixture/${SIZE}?${SLOW}`, nextFile(), {
      id: backgroundId("progress"),
      onProgress: (progress) => {
        updates.push(progress);
        finalBeforeResolve = progress.bytesDone === SIZE && !resolved;
      },
    });

    resolved = true;
    expect(finalBeforeResolve).toBe(true);
    expect(updates.length).toBeGreaterThanOrEqual(1);

    for (let index = 1; index < updates.length; index++) {
      expect(updates[index]?.bytesDone).toBeGreaterThanOrEqual(updates[index - 1]?.bytesDone ?? 0);
    }

    for (const update of updates) {
      expect(update.totalBytes).toBe(SIZE);
    }
  });

  it("keeps the old file until an overwriting download is complete", async () => {
    const destination = nextFile();
    await destination.writeText("old contents");

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}`, destination, {
        id: backgroundId("overwrite"),
        overwrite: true,
      }),
    );

    expect(await destination.text()).toBe("old contents");
    releaseHolds();
    await pending;
    await expectFixture(destination, SIZE);
  });

  // Rejections before anything starts

  it("rejects alreadyExists for an id that still has a record, and frees the id once its outcome is delivered", async () => {
    const id = backgroundId("taken");
    const first = nextFile();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}`, first, { id }),
    );

    const second = nextFile();

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100`, second, { id }),
    );

    expect(error.code).toBe("alreadyExists");
    expect(error.message).toContain(id);
    expect(second.exists).toBe(false);
    expect((await recordOf(id))?.state).toBe("active");
    releaseHolds();
    await pending;
    await expectFixture(first, SIZE);
    await Network.backgroundDownload(`${BASE}/fixture/100`, second, { id });
    await expectFixture(second, 100);
  });

  it("rejects alreadyExists for an id whose stored outcome was not delivered yet", async () => {
    const id = backgroundId("undelivered");
    const first = nextFile();

    await parkedWithNoWaiter(id, () =>
      Network.backgroundDownload(`${BASE}/fixture/${SMALL_SIZE}`, first, { id }),
    );

    releaseHolds();
    await stored(id, "completed");
    const second = nextFile();

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100`, second, { id }),
    );

    expect(error.code).toBe("alreadyExists");
    expect(second.exists).toBe(false);
    expect((await recordOf(id))?.state).toBe("completed");
  });

  it("rejects alreadyExists for an existing destination file without overwrite, and leaves no record", async () => {
    const destination = nextFile();
    await destination.writeText("old");
    const id = backgroundId("occupied");
    const record = recordId("occupied");

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100?record=${record}`, destination, { id }),
    );

    expect(error.code).toBe("alreadyExists");
    expect(error.message).not.toContain(id);
    expect(await destination.text()).toBe("old");
    expect(await recordOf(id)).toBeUndefined();
    expect(await recorded(record)).toEqual([]);
  });

  it("rejects notFound for a File whose folder is missing, and leaves no record", async () => {
    const id = backgroundId("no-folder");
    const destination = FileSystem.createFile(`${root.uri}missing-folder/file.bin`);

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100`, destination, { id }),
    );

    expect(error.code).toBe("notFound");
    expect(await recordOf(id)).toBeUndefined();
  });

  it("rejects invalidArgument for an empty id and for a URL that is not http or https, and leaves no record", async () => {
    const destination = nextFile();

    const empty = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100`, destination, { id: "" }),
    );

    expect(empty.code).toBe("invalidArgument");
    const id = backgroundId("bad-url");

    for (const url of ["not a url", "ftp://example.com/file.bin", "/fixture/100"]) {
      const error = await rejection(Network.backgroundDownload(url, destination, { id }));
      expect(error.code).toBe("invalidArgument");
    }

    expect(destination.exists).toBe(false);
    expect(await Network.pendingBackgroundDownloads()).toEqual([]);
  });

  it("rejects invalidArgument while the app is not the foreground app, and leaves no record", async () => {
    const destination = nextFile();
    const id = backgroundId("background");
    const record = recordId("background");
    NetworkTestHooks.simulateBackgroundApp(true);

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100?record=${record}`, destination, { id }),
    );

    expect(error.code).toBe("invalidArgument");
    expect(await recordOf(id)).toBeUndefined();
    expect(await recorded(record)).toEqual([]);
    expect(destination.exists).toBe(false);
    // Back in the foreground the same call starts.
    NetworkTestHooks.simulateBackgroundApp(false);
    await Network.backgroundDownload(`${BASE}/fixture/100`, destination, { id });
    await expectFixture(destination, 100);
  });

  it("starts nothing for an aborted signal and leaves no record", async () => {
    const destination = nextFile();
    const id = backgroundId("pre-aborted");
    const record = recordId("pre-aborted");

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100?record=${record}`, destination, {
        id,
        signal: abortedSignal(),
      }),
    );

    expect(error.code).toBe("cancelled");
    expect(await recordOf(id)).toBeUndefined();
    expect(await recorded(record)).toEqual([]);
    expect(destination.exists).toBe(false);
  });

  // List and attach

  it("lists an active record while a download runs, and no record once its outcome was delivered", async () => {
    const id = backgroundId("listed");
    const url = `${BASE}/fixture/${SIZE}?${SLOW}`;

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(url, nextFile(), { id }),
    );

    expect(await recordOf(id)).toEqual({ id, url, state: "active" });
    releaseHolds();
    await pending;
    expect(await recordOf(id)).toBeUndefined();
  });

  it("attaches to an active download, reports progress and resolves with the file", async () => {
    const id = backgroundId("attach-active");
    const destination = nextFile();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?${SLOW}`, destination, { id }),
    );

    const updates: Array<ByteProgress> = [];

    const attached = Network.attachBackgroundDownload(id, {
      onProgress: (progress) => updates.push(progress),
    });

    releaseHolds();
    const file = await attached;
    expect(file.uri).toBe(destination.uri);
    expect((await pending).uri).toBe(destination.uri);
    await expectFixture(file, SIZE);
    expect(updates.length).toBeGreaterThanOrEqual(1);
    // Progress counts every byte received, not only those after the attach.
    expect(updates[0]?.bytesDone).toBeGreaterThan(0);
    expect(updates.at(-1)?.bytesDone).toBe(SIZE);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("settles every promise waiting on one id with the same outcome", async () => {
    const id = backgroundId("shared");
    const destination = nextFile();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}`, destination, { id }),
    );

    const first = Network.attachBackgroundDownload(id);
    const second = Network.attachBackgroundDownload(id);
    releaseHolds();
    const files = await Promise.all([pending, first, second]);
    expect(files.map((file) => file.uri)).toEqual([
      destination.uri,
      destination.uri,
      destination.uri,
    ]);
    await expectFixture(destination, SIZE);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("attaches to a stored completed outcome at once, then forgets the record", async () => {
    const id = backgroundId("stored-completed");
    const destination = nextFile();
    const url = `${BASE}/fixture/${SMALL_SIZE}`;
    await parkedWithNoWaiter(id, () => Network.backgroundDownload(url, destination, { id }));
    releaseHolds();
    expect(await stored(id, "completed")).toEqual({ id, url, state: "completed" });
    const file = await Network.attachBackgroundDownload(id);
    expect(file.uri).toBe(destination.uri);
    await expectFixture(file, SMALL_SIZE);
    expect(await recordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundDownload(id))).code).toBe("notFound");
  });

  it("attaches to a stored failed outcome with its code and status, then forgets the record", async () => {
    const id = backgroundId("stored-failed");
    const destination = nextFile();
    // The reply waits, so the start promise can be dropped before the download fails.
    Network.backgroundDownload(`${BASE}/status/404?delay=3000`, destination, { id }).catch(
      () => {},
    );
    await stored(id, "active");
    await NetworkTestHooks.detachBackgroundDownloadWaiters(id);
    await stored(id, "failed");
    const error = await rejection(Network.attachBackgroundDownload(id));
    expect(error.code).toBe("httpError");
    expect(error.status).toBe(404);
    expect(destination.exists).toBe(false);
    expect(await recordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundDownload(id))).code).toBe("notFound");
  });

  it("rejects notFound when attaching to an unknown id", async () => {
    const error = await rejection(Network.attachBackgroundDownload(backgroundId("unknown")));
    expect(error.code).toBe("notFound");
  });

  it("cancels an active download when the attach signal is already aborted", async () => {
    const id = backgroundId("attach-aborted");
    const folder = nextDirectory();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?${SLOW}`, nextFile(folder), { id }),
    );

    const attached = Network.attachBackgroundDownload(id, { signal: abortedSignal() });
    attached.catch(() => {});
    releaseHolds();
    expect((await rejection(attached)).code).toBe("cancelled");
    expect((await rejection(pending)).code).toBe("cancelled");
    expect(await namesIn(folder)).toEqual([]);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("resolves a stored completed outcome even when the attach signal is already aborted", async () => {
    const id = backgroundId("attach-aborted-done");
    const destination = nextFile();

    await parkedWithNoWaiter(id, () =>
      Network.backgroundDownload(`${BASE}/fixture/${SMALL_SIZE}`, destination, { id }),
    );

    releaseHolds();
    await stored(id, "completed");
    const file = await Network.attachBackgroundDownload(id, { signal: abortedSignal() });
    expect(file.uri).toBe(destination.uri);
    await expectFixture(file, SMALL_SIZE);
    expect(await recordOf(id)).toBeUndefined();
  });

  // Cancel

  it("rejects cancelled after an abort on the start, with no partial data and no record left", async () => {
    const id = backgroundId("abort-start");
    const folder = nextDirectory();
    const controller = new AbortController();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?${SLOW}`, nextFile(folder), {
        id,
        signal: controller.signal,
      }),
    );

    controller.abort();
    releaseHolds();
    const error = await rejection(pending);
    expect(error.code).toBe("cancelled");
    // Both are already true when the promise rejects (ADR 0017).
    expect(await namesIn(folder)).toEqual([]);
    expect(await partialsIn(folder)).toEqual([]);
    expect(await recordOf(id)).toBeUndefined();
    // The id is free again.
    const again = await Network.backgroundDownload(`${BASE}/fixture/100`, nextFile(folder), { id });
    await expectFixture(again, 100);
  });

  it("rejects cancelled after an abort on an attach, with no partial data and no record left", async () => {
    const id = backgroundId("abort-attach");
    const folder = nextDirectory();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?${SLOW}`, nextFile(folder), { id }),
    );

    const controller = new AbortController();
    const first = Network.attachBackgroundDownload(id);
    const second = Network.attachBackgroundDownload(id, { signal: controller.signal });
    first.catch(() => {});
    second.catch(() => {});
    controller.abort();
    releaseHolds();

    // Every promise waiting on the id gets the same outcome.
    for (const waiting of [second, first, pending]) {
      expect((await rejection(waiting)).code).toBe("cancelled");
    }

    expect(await namesIn(folder)).toEqual([]);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("resolves with the file when the abort arrives after the download finished", async () => {
    const id = backgroundId("late-abort");
    const destination = nextFile();
    const controller = new AbortController();

    const { download: pending } = await parked("before-settle", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SMALL_SIZE}`, destination, {
        id,
        signal: controller.signal,
      }),
    );

    controller.abort();
    releaseHolds();
    const file = await pending;
    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SMALL_SIZE);
    expect(await recordOf(id)).toBeUndefined();
  });

  // Failures

  for (const status of [404, 500]) {
    it(`fails httpError with status ${status} and leaves the destination untouched`, async () => {
      const id = backgroundId(`status-${status}`);
      const folder = nextDirectory();
      const destination = nextFile(folder);
      await destination.writeText("keep me");

      const error = await rejection(
        Network.backgroundDownload(`${BASE}/status/${status}`, destination, {
          id,
          overwrite: true,
        }),
      );

      expect(error.code).toBe("httpError");
      expect(error.status).toBe(status);
      expect(await destination.text()).toBe("keep me");
      expect(await namesIn(folder)).toEqual(["file.bin"]);
      expect(await recordOf(id)).toBeUndefined();
    });
  }

  it("fails alreadyExists for an existing name inside a Directory, and keeps the old file", async () => {
    const id = backgroundId("named-conflict");
    const folder = nextDirectory();
    await folder.createFile("photo.jpg").writeText("old");

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100/photo.jpg`, folder, { id }),
    );

    expect(error.code).toBe("alreadyExists");
    expect(await namesIn(folder)).toEqual(["photo.jpg"]);
    expect(await FileSystem.createFile(`${folder.uri}photo.jpg`).text()).toBe("old");
    expect(await recordOf(id)).toBeUndefined();

    const replaced = await Network.backgroundDownload(`${BASE}/fixture/100/photo.jpg`, folder, {
      id,
      overwrite: true,
    });

    await expectFixture(replaced, 100);
    expect(await namesIn(folder)).toEqual(["photo.jpg"]);
  });
});
