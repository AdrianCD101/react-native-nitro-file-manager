import { PermissionsAndroid } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { backgroundId, eventually } from "./backgroundDownloadSupport";
import {
  parkedUpload,
  parkedUploadWithNoWaiter,
  pattern,
  releaseUploadHolds,
  snapshots,
  storedUpload,
  uploadRecordOf,
  uploadRequests,
  uploadSummary,
} from "./backgroundUploadSupport";
import { BASE, CLOSED, OTHER_ORIGIN, recordId } from "./networkHarnessSupport";

const SIZE = 2 * 1024 * 1024;

// Where the fixture server closes every connection, before the end of the body.
const DROP_AFTER = 65_536;

// The system drops notification updates past about five a second, so the first can be lost after a
// busy test. SIZE can fit in the sockets' buffers and send no other; this body keeps them coming.
const LONG_SIZE = 16 * 1024 * 1024;

// A body that fits in the sockets' buffers whole.
const SMALL_SIZE = 4096;

// Where the fixture server closes every connection to the small body.
const SMALL_DROP_AFTER = 1024;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

describe("Network background uploads (Android)", () => {
  const root = setupCacheRoot("harness-background-upload-android");
  let sequence = 0;

  async function source(length: number): Promise<File> {
    sequence += 1;
    const file = FileSystem.file(`${root.uri}${sequence}.bin`);
    await file.writeBytes(pattern(length, sequence));

    return file;
  }

  beforeEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  afterEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  it("resolves with a redirect's status when it points at another origin, and sends that origin nothing", async () => {
    const id = backgroundId("upload-cross-origin");
    const record = recordId("background-upload-cross-origin");
    const target = `${OTHER_ORIGIN}/upload?record=${record}`;
    const file = await source(SMALL_SIZE);
    // The other origin records what reaches it: one request for a direct upload.
    await Network.upload(file, target);
    expect(await uploadRequests(record)).toHaveLength(1);

    const result = await Network.backgroundUpload(
      file,
      `${BASE}/upload?status=307&location=${encodeURIComponent(target)}`,
      { id, headers: { "X-Api-Key": "secret" } },
    );

    expect(result.status).toBe(307);
    expect(result.headers.location).toBe(target);
    expect(await uploadRequests(record)).toHaveLength(1);
  });

  it("rejects permissionDenied, not notForeground, when the system denies user-initiated jobs, and leaves no record or snapshot", async () => {
    const file = await source(64);
    const id = backgroundId("jobs-denied");
    const record = recordId("jobs-denied");
    NetworkTestHooks.denyUserInitiatedJobs(true);

    try {
      const error = await rejection(
        Network.backgroundUpload(file, `${BASE}/upload?record=${record}`, { id }),
      );

      // The app is the foreground app, so waiting for AppState 'active' would not help.
      expect(error.code).toBe("permissionDenied");
      expect(error.message).toContain("RUN_USER_INITIATED_JOBS");
      expect(await uploadRecordOf(id)).toBeUndefined();
      expect(await uploadRequests(record)).toEqual([]);
      expect(await snapshots()).toBe(0);
    } finally {
      NetworkTestHooks.denyUserInitiatedJobs(false);
    }

    // Once the system allows the jobs again, the same call starts.
    const result = await Network.backgroundUpload(file, `${BASE}/upload?record=${record}`, { id });
    expect(result.status).toBe(200);
  });

  // Connection failures are judged by progress

  it("fails networkError after two requests when the server drops every request at the same byte, with no snapshot left", async () => {
    const id = backgroundId("same-byte");
    const record = recordId("same-byte");

    // The small body fits in the socket buffers, so each attempt counts it all as sent before the
    // server closes; no later attempt can count more, so the second ends the upload.
    const error = await rejection(
      Network.backgroundUpload(
        await source(SMALL_SIZE),
        `${BASE}/upload?record=${record}&dropAfter=${SMALL_DROP_AFTER}`,
        { id },
      ),
    );

    expect(error.code).toBe("networkError");
    const requests = await uploadRequests(record);
    expect(requests.length).toBe(2);

    for (const request of requests) {
      expect(request.dropped).toBe(true);
    }

    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  // Sources other than file://, which upload accepts too (ADR-0036)

  it("sends a snapshot of a content:// document", async () => {
    // The content backend suites reject an existing folder, so leave it exactly as found.
    const backing = FileSystem.directory(`${FileSystem.cacheDirectory}harness-content/`);
    const created = !backing.exists;

    if (created) {
      backing.create();
    }

    const name = `background-upload-${Date.now()}.bin`;
    await FileSystem.file(`${backing.uri}${name}`).writeBytes(pattern(SMALL_SIZE, 11));
    const document = FileSystem.file(`content://com.nitrofilemanagerexample.harness/${name}`);
    const record = recordId("content-source");

    try {
      const result = await Network.backgroundUpload(document, `${BASE}/upload?record=${record}`, {
        id: backgroundId("content-source"),
      });

      expect(result.status).toBe(200);
      const received = await uploadSummary(record);
      expect(received.size).toBe(SMALL_SIZE);
      expect(received.sha256).toBe(await document.hash("sha256"));
      expect(await snapshots()).toBe(0);
    } finally {
      if (created) {
        await backing.remove({ idempotent: true });
      } else {
        await FileSystem.file(`${backing.uri}${name}`).remove({ idempotent: true });
      }
    }
  });

  it("sends a snapshot of an asset:// file", async () => {
    const asset = FileSystem.file("asset:///harness/hello.txt");
    const record = recordId("asset-source");

    const result = await Network.backgroundUpload(asset, `${BASE}/upload?record=${record}`, {
      id: backgroundId("asset-source"),
    });

    expect(result.status).toBe(200);
    const received = await uploadSummary(record);
    expect(received.size).toBeGreaterThan(0);
    expect(received.sha256).toBe(await asset.hash("sha256"));
    expect(await snapshots()).toBe(0);
  });

  it("fails networkError when nothing listens, and leaves no record or snapshot", async () => {
    const id = backgroundId("refused");

    const error = await rejection(
      Network.backgroundUpload(await source(4096), `${CLOSED}/upload`, { id }),
    );

    expect(error.code).toBe("networkError");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("stores networkError once no JS waits, when an attempt gets no further", async () => {
    const id = backgroundId("same-byte-stored");

    await parkedUploadWithNoWaiter(id, async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?dropAfter=${DROP_AFTER}`, {
        id,
      }),
    );

    releaseUploadHolds();
    await storedUpload(id, "failed");
    expect(await snapshots()).toBe(0);
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("networkError");
    expect(await uploadRecordOf(id)).toBeUndefined();
  });

  // Stops from outside

  it("sends an active record that lost its job again when the foreground app next uses Network", async () => {
    const id = backgroundId("lost-job");
    const record = recordId("lost-job");
    const file = await source(SIZE);

    const pending = Network.backgroundUpload(file, `${BASE}/upload?record=${record}&slow=20`, {
      id,
    });

    pending.catch(() => {});
    await eventually(
      () => uploadRequests(record),
      (requests) => (requests[0]?.bytes ?? 0) > 0,
    );

    // While the app is not the foreground app, nothing schedules the job again.
    NetworkTestHooks.simulateBackgroundApp(true);

    try {
      await NetworkTestHooks.dropBackgroundUploadTransfer(id);
      expect((await uploadRecordOf(id))?.state).toBe("active");
      await sleep(500);
      expect((await uploadRecordOf(id))?.state).toBe("active");
      expect((await uploadRequests(record)).length).toBe(1);
      expect(await snapshots()).toBe(1);
    } finally {
      NetworkTestHooks.simulateBackgroundApp(false);
    }

    // Back in the foreground, the next use of Network schedules it and the waiting start resolves.
    expect((await Network.attachBackgroundUpload(id)).status).toBe(200);
    expect((await pending).status).toBe(200);
    const requests = await uploadRequests(record);
    expect(requests.length).toBe(2);
    expect(requests[1]?.finished).toBe(true);
    expect(requests[1]?.bytes).toBe(SIZE);
    expect((await uploadSummary(record)).sha256).toBe(await file.hash("sha256"));
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  // The notification's Cancel

  it("keeps a failed record with cancelled after the notification's Cancel with no JS waiting", async () => {
    const id = backgroundId("notification-cancel");

    await parkedUploadWithNoWaiter(id, async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?slow=20`, { id }),
    );

    const pressed = NetworkTestHooks.pressBackgroundUploadCancel(id);
    releaseUploadHolds();
    await pressed;
    expect((await uploadRecordOf(id))?.state).toBe("failed");
    expect(await snapshots()).toBe(0);
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("cancelled");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("notFound");
  });

  // The notification is read back from the system: grant POST_NOTIFICATIONS before the run.

  it("shows the caller's title and description instead of the file name", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("upload-notification-words");

    const upload = Network.backgroundUpload(await source(LONG_SIZE), `${BASE}/upload?slow=30`, {
      id,
      android: { notification: { title: "Uploading photo", description: "Holiday album" } },
    });

    // The system may drop an update that follows the last too closely, so read until one lands.
    const shown = await eventually(
      () => NetworkTestHooks.backgroundUploadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown).toMatchObject({
      shown: true,
      title: "Uploading photo",
      description: "Holiday album",
    });
    await upload;
  });

  it("titles an upload's notification with the source's name and shows no line under it by default", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("upload-notification-default");
    const file = await source(LONG_SIZE);

    const upload = Network.backgroundUpload(file, `${BASE}/upload?slow=30`, { id });

    const shown = await eventually(
      () => NetworkTestHooks.backgroundUploadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown?.title).toBe(file.basename);
    expect(shown?.description).toBeUndefined();
    await upload;
  });

  it("keeps the caller's words when the system runs a dropped upload's job again from the stored record", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(true);
    const id = backgroundId("upload-notification-rescheduled");

    const { upload } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(LONG_SIZE), `${BASE}/upload?slow=30`, {
        id,
        android: { notification: { title: "Uploading photo", description: "Holiday album" } },
      }),
    );

    // While the app is not the foreground app, nothing schedules the dropped job again.
    NetworkTestHooks.simulateBackgroundApp(true);
    const dropped = NetworkTestHooks.dropBackgroundUploadTransfer(id);
    releaseUploadHolds();
    await dropped;
    expect((await uploadRecordOf(id))?.state).toBe("active");

    // Back in the foreground, the listing schedules a new job from the stored record.
    NetworkTestHooks.simulateBackgroundApp(false);
    await Network.pendingBackgroundUploads();

    const shown = await eventually(
      () => NetworkTestHooks.backgroundUploadNotification(id).catch(() => undefined),
      (notification) => notification?.percent !== undefined,
    );

    expect(shown).toMatchObject({
      shown: true,
      title: "Uploading photo",
      description: "Holiday album",
    });
    expect((await upload).status).toBe(200);
  });

  it("rejects the waiting promise cancelled after the notification's Cancel, and keeps no record or snapshot", async () => {
    const id = backgroundId("notification-cancel-waiting");

    const { upload: pending } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?slow=20`, { id }),
    );

    const pressed = NetworkTestHooks.pressBackgroundUploadCancel(id);
    releaseUploadHolds();
    expect((await rejection(pending)).code).toBe("cancelled");
    await pressed;
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });
});
