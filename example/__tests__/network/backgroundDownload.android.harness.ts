import { PermissionsAndroid } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  backgroundId,
  eventually,
  parked,
  parkedWithNoWaiter,
  recordOf,
  releaseHolds,
  stored,
} from "./backgroundDownloadSupport";
import {
  BASE,
  CLOSED,
  expectFixture,
  namesIn,
  OTHER_ORIGIN,
  partialsIn,
  recordId,
  recorded,
} from "./networkHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const SIZE = 2 * 1024 * 1024;

/** Where the fixture server closes a connection mid-body. */
const DROP_AFTER = 600_000;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** How many record files `folder` holds; none while it does not exist. */
async function recordFilesIn(folder: Directory): Promise<number> {
  if (!folder.exists) {
    return 0;
  }

  const entries = await folder.list();

  return entries.filter((entry) => !entry.isDirectory && entry.basename.endsWith(".json")).length;
}

describe("Network background downloads (Android)", () => {
  const root = setupCacheRoot("harness-background-android");
  let sequence = 0;

  function nextDirectory(): Directory {
    sequence += 1;

    return root.createDirectory(`dir-${sequence}`);
  }

  function nextFile(folder: Directory = nextDirectory()): File {
    return FileSystem.file(`${folder.uri}file.bin`);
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

    const destinations = [
      FileSystem.directory(TREE),
      FileSystem.file(`${TREE}/document/root%2Fpicked.bin`),
      FileSystem.file("asset:///harness/hello.txt"),
      // A file:// path outside the app's own storage.
      FileSystem.file("file:///storage/emulated/0/Download/nfm-not-sandbox.bin"),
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

  it("stops at a redirect to another origin with httpError and its status, and sends that origin nothing", async () => {
    const id = backgroundId("cross-origin");
    const record = recordId("background-cross-origin");
    const target = `${OTHER_ORIGIN}/fixture/512?record=${record}`;

    // The other origin records what reaches it: one request for a direct download.
    await Network.download(target, nextFile());
    expect(await recorded(record)).toHaveLength(1);

    const folder = nextDirectory();

    const error = await rejection(
      Network.backgroundDownload(
        `${BASE}/redirect-to?status=302&url=${encodeURIComponent(target)}`,
        folder,
        { id, headers: { "X-Api-Key": "secret" } },
      ),
    );

    expect(error.code).toBe("httpError");
    expect(error.status).toBe(302);
    expect(await namesIn(folder)).toEqual([]);
    expect(await recorded(record)).toHaveLength(1);
  });

  it("rejects permissionDenied, not notForeground, when the system denies user-initiated jobs, and leaves no record", async () => {
    const destination = nextFile();
    const id = backgroundId("jobs-denied");
    const record = recordId("jobs-denied");
    NetworkTestHooks.denyUserInitiatedJobs(true);

    try {
      const error = await rejection(
        Network.backgroundDownload(`${BASE}/fixture/100?record=${record}`, destination, { id }),
      );

      // The app is the foreground app, so waiting for AppState 'active' would not help.
      expect(error.code).toBe("permissionDenied");
      expect(error.message).toContain("RUN_USER_INITIATED_JOBS");
      expect(await recordOf(id)).toBeUndefined();
      expect(await recorded(record)).toEqual([]);
      expect(destination.exists).toBe(false);
    } finally {
      NetworkTestHooks.denyUserInitiatedJobs(false);
    }

    // Once the system allows the jobs again, the same call starts.
    await Network.backgroundDownload(`${BASE}/fixture/100`, destination, { id });
    await expectFixture(destination, 100);
  });

  // Connection failures are judged by progress

  it("completes after the connection dropped mid-body, without rejecting", async () => {
    const id = backgroundId("dropped");
    const record = recordId("dropped");
    const folder = nextDirectory();
    const destination = nextFile(folder);

    const file = await Network.backgroundDownload(
      `${BASE}/fixture/${SIZE}?dropAfter=${DROP_AFTER}&record=${record}`,
      destination,
      { id },
    );

    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["file.bin"]);
    const requests = await recorded(record);
    // Each attempt received new bytes and was followed by another from the partial file. How
    // many bytes reach the app before the server closes varies, so the counts are bounds.
    expect(requests.length).toBeGreaterThanOrEqual(Math.ceil(SIZE / DROP_AFTER));
    expect(requests[0]?.headers.range).toBeUndefined();

    for (const request of requests.slice(1)) {
      expect(request.headers.range).toMatch(/^bytes=[1-9]\d*-$/);
      expect(request.headers["if-range"]).toBe(`"fixture-${SIZE}-v0"`);
      expect(request.status).toBe(206);
    }
  });

  it("fails networkError when an attempt receives no bytes, with no partial data left", async () => {
    const folder = nextDirectory();

    // A reply whose connection closes before the first body byte.
    const closed = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?dropAfter=0`, nextFile(folder), {
        id: backgroundId("no-bytes"),
      }),
    );

    expect(closed.code).toBe("networkError");
    expect(closed.status).toBeUndefined();

    // A port nothing listens on.
    const refused = await rejection(
      Network.backgroundDownload(`${CLOSED}/fixture/1`, nextFile(folder), {
        id: backgroundId("refused"),
      }),
    );

    expect(refused.code).toBe("networkError");
    expect(await namesIn(folder)).toEqual([]);
    expect(await Network.pendingBackgroundDownloads()).toEqual([]);
  });

  it("stores networkError once no JS waits, when an attempt gets no further", async () => {
    const id = backgroundId("no-progress-stored");
    const folder = nextDirectory();

    // Without a validator every attempt starts over, and the server closes each at the same
    // byte. The first attempt's hold lets the start promise be dropped before the failure.
    await parkedWithNoWaiter(id, () =>
      Network.backgroundDownload(
        `${BASE}/fixture/${SIZE}?validator=none&dropAfter=65536`,
        nextFile(folder),
        {
          id,
        },
      ),
    );

    releaseHolds();
    await stored(id, "failed");
    expect(await namesIn(folder)).toEqual([]);
    expect((await rejection(Network.attachBackgroundDownload(id))).code).toBe("networkError");
    expect(await recordOf(id)).toBeUndefined();
  });

  it("fails networkError when a server without validators drops at the same byte every time", async () => {
    const record = recordId("no-progress");
    const folder = nextDirectory();

    const error = await rejection(
      Network.backgroundDownload(
        `${BASE}/fixture/${SIZE}?validator=none&dropAfter=${DROP_AFTER}&record=${record}`,
        nextFile(folder),
        { id: backgroundId("no-progress") },
      ),
    );

    expect(error.code).toBe("networkError");
    // The first attempt made progress, so another followed. An attempt that starts over and
    // gets no further ends the download; it never retries without end.
    const requests = await recorded(record);
    expect(requests.length).toBeGreaterThanOrEqual(2);

    for (const request of requests) {
      expect(request.headers.range).toBeUndefined();
    }

    expect(await namesIn(folder)).toEqual([]);
  });

  // Stops from outside

  it("continues an active record that lost its job from its partial file when the foreground app next uses Network", async () => {
    const id = backgroundId("lost-job");
    const record = recordId("lost-job");
    const folder = nextDirectory();
    const destination = nextFile(folder);

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20&record=${record}`, destination, {
        id,
      }),
    );

    // While the app is not the foreground app, nothing schedules the job again.
    NetworkTestHooks.simulateBackgroundApp(true);
    const dropped = NetworkTestHooks.dropBackgroundDownloadTransfer(id);
    releaseHolds();
    await dropped;
    const partials = await partialsIn(folder);
    expect(partials.length).toBe(1);
    const kept = partials[0]?.size ?? 0;
    expect(kept).toBeGreaterThan(0);
    expect((await recordOf(id))?.state).toBe("active");
    await sleep(500);
    expect((await partialsIn(folder))[0]?.size).toBe(kept);
    expect((await recordOf(id))?.state).toBe("active");
    expect((await recorded(record)).length).toBe(1);
    // Back in the foreground, the next use of Network schedules it, and the start promise
    // that was waiting all along resolves.
    NetworkTestHooks.simulateBackgroundApp(false);
    const attached = await Network.attachBackgroundDownload(id);
    expect(attached.uri).toBe(destination.uri);
    expect((await pending).uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["file.bin"]);
    const requests = await recorded(record);
    expect(requests.length).toBe(2);
    expect(requests[1]?.headers.range).toBe(`bytes=${kept}-`);
    expect(requests[1]?.headers["if-range"]).toBe(`"fixture-${SIZE}-v0"`);
    expect(requests[1]?.status).toBe(206);
    expect(await recordOf(id)).toBeUndefined();
  });

  // The notification's words. They are read back from the system, so the app must be allowed to
  // post notifications: grant POST_NOTIFICATIONS before the run.

  it("shows the caller's title and description, and keeps the title once the reply names the file", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("notification-words");

    const download = Network.backgroundDownload(
      `${BASE}/fixture/${SIZE}?slow=100`,
      nextDirectory(),
      {
        id,
        android: { notification: { title: "Downloading report", description: "Q4 PDF" } },
      },
    );

    // A determinate bar comes from a progress update, so the reply has named the file by then.
    // The system may drop an update that follows the last too closely, so read until one lands.
    const shown = await eventually(
      () => NetworkTestHooks.backgroundDownloadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown).toMatchObject({
      shown: true,
      title: "Downloading report",
      description: "Q4 PDF",
    });
    await download;
  });

  it("titles a download's notification with the file name and shows no line under it by default", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("notification-default");

    const download = Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=100`, nextFile(), {
      id,
    });

    const shown = await eventually(
      () => NetworkTestHooks.backgroundDownloadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown?.title).toBe("file.bin");
    expect(shown?.description).toBeUndefined();
    await download;
  });

  it("keeps the caller's words when the system runs a dropped job again from the stored record", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("notification-rescheduled");
    const destination = nextFile();

    const { download } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=100`, destination, {
        id,
        android: { notification: { title: "Downloading report", description: "Q4 PDF" } },
      }),
    );

    // While the app is not the foreground app, nothing schedules the dropped job again.
    NetworkTestHooks.simulateBackgroundApp(true);
    const dropped = NetworkTestHooks.dropBackgroundDownloadTransfer(id);
    releaseHolds();
    await dropped;
    expect((await recordOf(id))?.state).toBe("active");

    // Back in the foreground, the listing schedules a new job from the stored record.
    NetworkTestHooks.simulateBackgroundApp(false);
    await Network.pendingBackgroundDownloads();

    const shown = await eventually(
      () => NetworkTestHooks.backgroundDownloadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown).toMatchObject({
      shown: true,
      title: "Downloading report",
      description: "Q4 PDF",
    });
    expect((await download).uri).toBe(destination.uri);
  });

  // The notification's Cancel

  it("keeps a failed record with cancelled after the notification's Cancel with no JS waiting", async () => {
    const id = backgroundId("notification-cancel");
    const folder = nextDirectory();

    await parkedWithNoWaiter(id, () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20`, nextFile(folder), { id }),
    );

    const pressed = NetworkTestHooks.pressBackgroundDownloadCancel(id);
    releaseHolds();
    await pressed;
    expect((await recordOf(id))?.state).toBe("failed");
    expect(await namesIn(folder)).toEqual([]);
    const error = await rejection(Network.attachBackgroundDownload(id));
    expect(error.code).toBe("cancelled");
    expect(await recordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundDownload(id))).code).toBe("notFound");
  });

  it("rejects the waiting promise cancelled after the notification's Cancel, and keeps no record", async () => {
    const id = backgroundId("notification-cancel-waiting");
    const folder = nextDirectory();

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20`, nextFile(folder), { id }),
    );

    const pressed = NetworkTestHooks.pressBackgroundDownloadCancel(id);
    releaseHolds();
    expect((await rejection(pending)).code).toBe("cancelled");
    await pressed;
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
    // The folder is seen before the swap commits, so nothing of the download is kept.
    expect(await namesIn(folder)).toEqual(["file.bin"]);
    expect(await partialsIn(folder)).toEqual([]);
    expect(await recordOf(id)).toBeUndefined();
  });

  // Records

  it("keeps its records in the no-backup folder, out of Auto Backup", async () => {
    const folderName = "nitro-file-manager/background-downloads/";
    const backedUp = FileSystem.directory(`${FileSystem.documentDirectory}${folderName}`);
    const noBackup = FileSystem.directory(`${FileSystem.noBackupDirectory}${folderName}`);
    // Counted, not listed by name: a record file is named by a digest of its id.
    const backedUpBefore = await recordFilesIn(backedUp);
    const noBackupBefore = await recordFilesIn(noBackup);
    const id = backgroundId("no-backup");

    const { download: pending } = await parked("after-first-chunk", () =>
      Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=20`, nextFile(), { id }),
    );

    try {
      // Auto Backup includes the files folder, and a record holds the request headers.
      expect(await recordFilesIn(backedUp)).toBe(backedUpBefore);
      expect(await recordFilesIn(noBackup)).toBe(noBackupBefore + 1);
    } finally {
      releaseHolds();
    }

    await pending;
    expect(await recordFilesIn(noBackup)).toBe(noBackupBefore);
  });
});
