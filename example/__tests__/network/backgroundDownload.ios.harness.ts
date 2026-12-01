import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError, Network } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  backgroundId,
  eventually,
  parked,
  recordOf,
  releaseHolds,
} from "./backgroundDownloadSupport";
import {
  abortedSignal,
  BASE,
  expectFixture,
  namesIn,
  partialsIn,
  recordId,
  recorded,
} from "./networkHarnessSupport";

const SIZE = 2 * 1024 * 1024;

/** Where the fixture server closes a connection mid-body. */
const DROP_AFTER = 600_000;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

describe("Network background downloads (iOS)", () => {
  const root = setupCacheRoot("harness-background-ios");
  let sequence = 0;

  function nextDirectory(): Directory {
    sequence += 1;

    return root.createDirectory(`dir-${sequence}`);
  }

  function nextFile(folder: Directory = nextDirectory()): File {
    return FileSystem.createFile(`${folder.uri}file.bin`);
  }

  beforeEach(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  afterEach(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  it("rejects invalidArgument for a destination that is not a sandbox entry, and leaves no record", async () => {
    const id = backgroundId("not-sandbox");
    const record = recordId("not-sandbox");
    const url = `${BASE}/fixture/100?record=${record}`;

    // Outside every container of the app, as a folder picked in place is.
    const destinations = [
      FileSystem.createDirectory("file:///private/var/tmp/nfm-background-outside/"),
      FileSystem.createFile("file:///private/var/tmp/nfm-background-outside.bin"),
    ];

    for (const destination of destinations) {
      const error = await rejection(
        Network.backgroundDownload(url, destination, { id, overwrite: true }),
      );

      expect(error.code).toBe("invalidArgument");
    }

    expect(await recordOf(id)).toBeUndefined();
    expect(await recorded(record)).toEqual([]);
  });

  // The system decides when to give up on a connection.

  it("ends a download whose connection drops mid-body, completed or failed networkError", async () => {
    const id = backgroundId("dropped");
    const record = recordId("dropped");
    const folder = nextDirectory();
    const destination = nextFile(folder);
    let outcome = "completed";

    try {
      await Network.backgroundDownload(
        `${BASE}/fixture/${SIZE}?dropAfter=${DROP_AFTER}&record=${record}`,
        destination,
        { id },
      );
    } catch (error) {
      if (!(error instanceof FileSystemError)) {
        throw error;
      }

      outcome = error.code;
    }

    const requests = await recorded(record);
    // The README states which of the two the system does; this line is the evidence.
    console.log(
      `background download after a dropped connection: ${outcome}, ${requests.length} request(s)`,
    );

    if (outcome === "completed") {
      await expectFixture(destination, SIZE);
      expect(await namesIn(folder)).toEqual(["file.bin"]);
    } else {
      expect(outcome).toBe("networkError");
      expect(await namesIn(folder)).toEqual([]);
    }

    // It never stays active without end.
    expect(await recordOf(id)).toBeUndefined();
  });

  it("starts a transfer the system cancelled again, and completes", async () => {
    const id = backgroundId("system-cancel");
    const record = recordId("system-cancel");
    const folder = nextDirectory();
    const destination = nextFile(folder);

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20&record=${record}`, destination, {
        id,
      }),
    );

    const dropped = NetworkTestHooks.dropBackgroundDownloadTransfer(id);
    releaseHolds();
    await dropped;
    // A stop from outside is not an error: the record stays, and the download goes on.
    const file = await pending;
    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["file.bin"]);
    expect((await recorded(record)).length).toBeGreaterThanOrEqual(2);
    expect(await recordOf(id)).toBeUndefined();
  });

  it("leaves a transfer it started again without one when the system cancels it before any byte", async () => {
    const id = backgroundId("cancelled-twice");
    const record = recordId("cancelled-twice");
    const folder = nextDirectory();

    // The server answers the first request and holds every later one with nothing sent, so the
    // transfer the library starts again receives no byte.
    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(
        `${BASE}/fixture/${SIZE}?slow=20&record=${record}&holdAfter=1`,
        nextFile(folder),
        { id },
      ),
    );

    const first = NetworkTestHooks.dropBackgroundDownloadTransfer(id);
    releaseHolds();
    await first;

    // The library started it again: the second request reached the server, which holds it.
    await eventually(
      () => recorded(record),
      (requests) => requests.length === 2,
    );

    await NetworkTestHooks.dropBackgroundDownloadTransfer(id);
    // A restart that made no progress is not followed by another in this launch (ADR 0032).
    // The record stays active for the next launch, and no third request is made. A third
    // request would reach the server within milliseconds, so one second shows it is absent.
    expect((await recordOf(id))?.state).toBe("active");
    await sleep(1000);
    expect((await recorded(record)).length).toBe(2);
    expect((await recordOf(id))?.state).toBe("active");

    // The caller can still cancel it, and nothing is left.
    const attached = Network.attachBackgroundDownload(id, { signal: abortedSignal() });
    expect((await rejection(attached)).code).toBe("cancelled");
    expect((await rejection(pending)).code).toBe("cancelled");
    expect(await namesIn(folder)).toEqual([]);
    expect(await recordOf(id)).toBeUndefined();
  });

  // Placement

  it("fails isADirectory when a folder takes a File destination mid-download", async () => {
    const id = backgroundId("taken-by-folder");
    const folder = nextDirectory();
    const destination = nextFile(folder);

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}`, destination, { id, overwrite: true }),
    );

    folder.createDirectory("file.bin");
    releaseHolds();
    const error = await rejection(pending);
    expect(error.code).toBe("isADirectory");
    // The swap is one rename that commits first, so the complete download is never deleted:
    // it stays beside the destination and the error names it.
    const partials = await partialsIn(folder);
    expect(partials.length).toBe(1);
    const retained = partials[0];

    if (retained === undefined) {
      throw new Error("Missing retained download");
    }

    await expectFixture(retained, SIZE);
    expect(error.message).toContain(retained.basename);
    expect(error.message).toContain("retained");
    expect(await recordOf(id)).toBeUndefined();
  });

  it("never completes with a body cut short of its Content-Length: fails networkError with no file and no record, or completes whole", async () => {
    const id = backgroundId("cut-short");
    const record = recordId("cut-short");
    const folder = nextDirectory();
    const destination = nextFile(folder);
    let outcome = "completed";

    // One write of half the announced body, then the server closes the connection.
    try {
      await Network.backgroundDownload(
        `${BASE}/fixture/2000?dropAfter=1000&record=${record}`,
        destination,
        { id },
      );
    } catch (error) {
      if (!(error instanceof FileSystemError)) {
        throw error;
      }

      outcome = error.code;
    }

    const requests = await recorded(record);
    // Whether the system gives up, resumes by itself, or hands the cut file over is its choice;
    // this line is the evidence. A cut file must never be placed.
    console.log(
      `background download cut short of its Content-Length: ${outcome}, ${requests.length} request(s), file ${destination.exists ? `${destination.size} bytes` : "none"}`,
    );

    if (outcome === "completed") {
      await expectFixture(destination, 2000);
      expect(await namesIn(folder)).toEqual(["file.bin"]);
    } else {
      expect(outcome).toBe("networkError");
      expect(await namesIn(folder)).toEqual([]);
      expect(await partialsIn(folder)).toEqual([]);
    }

    expect(await recordOf(id)).toBeUndefined();
  });

  // A cancel ends the download itself

  it("rejects cancelled at the caller's cancel before the system reports the cancelled task, and keeps no record", async () => {
    const id = backgroundId("cancel-unreported");
    const folder = nextDirectory();
    const controller = new AbortController();

    // The session's delegate queue parks after the first chunk, so the system cannot report the
    // cancelled task until the hold is released.
    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20`, nextFile(folder), {
        id,
        signal: controller.signal,
      }),
    );

    try {
      controller.abort();

      const outcome = await Promise.race([
        rejection(pending).then((error) => error.code),
        sleep(5000).then(() => "still pending with the delegate queue parked"),
      ]);

      // The record is gone before the system reports the task, so a process that died now would
      // leave nothing for the next launch to download again.
      expect(outcome).toBe("cancelled");
      expect(await recordOf(id)).toBeUndefined();
      expect(await namesIn(folder)).toEqual([]);
    } finally {
      releaseHolds();
    }
  });
});
