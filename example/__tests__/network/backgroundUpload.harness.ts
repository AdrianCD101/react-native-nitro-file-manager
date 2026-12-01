import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it } from "react-native-harness";
import { File, FileSystem, Network } from "react-native-nitro-file-manager";
import type {
  BackgroundUploadOptions,
  ByteProgress,
  FileSystemEntry,
  UploadOptions,
} from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { backgroundId, eventually, parked, recordOf } from "./backgroundDownloadSupport";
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
import { RequestHeadersSchema, UploadSummarySchema } from "./fixtureServerSchemas";
import type { UploadSummary } from "./fixtureServerSchemas";
import { abortedSignal, BASE, expectFixture, recordId } from "./networkHarnessSupport";

/** Several chunks, so an upload is still running when a test looks at it. */
const SIZE = 2 * 1024 * 1024;

/** The fixture server waits this long after each chunk of the body it reads. */
const SLOW = "slow=20";

/** Where the fixture server closes a connection mid-body, with the reads slowed down. */
const DROP_AFTER = 512 * 1024;

/** The fixture server's URL for an upload recorded under `record`, with more query when given. */
function uploadUrl(record: string, query = ""): string {
  return `${BASE}/upload?record=${record}${query === "" ? "" : `&${query}`}`;
}

/** A slow upload URL recorded under `record`, so a test can act while its body arrives. */
function slowUploadUrl(record: string): string {
  return uploadUrl(record, SLOW);
}

/** Wait until the server has received part of the first request's body under `record`. */
async function bodyArriving(record: string): Promise<void> {
  await eventually(
    () => uploadRequests(record),
    (requests) => (requests[0]?.bytes ?? 0) > 0,
  );
}

/** What the server received from `upload` and from `backgroundUpload` for the same options. */
async function sentBoth(
  file: File,
  options: Omit<UploadOptions, "signal" | "onProgress">,
): Promise<{ foreground: UploadSummary; background: UploadSummary }> {
  const foreground = parse(
    UploadSummarySchema,
    JSON.parse((await Network.upload(file, `${BASE}/upload`, options)).body),
  );

  const record = recordId("same-request");
  const backgroundOptions: BackgroundUploadOptions = { ...options, id: backgroundId("same") };
  await Network.backgroundUpload(file, uploadUrl(record), backgroundOptions);

  return { foreground, background: await uploadSummary(record) };
}

describe("Network background uploads", () => {
  const root = setupCacheRoot("harness-background-upload");
  let sequence = 0;

  /** A file under the root filled with `length` pattern bytes. */
  async function source(length: number, extension = "bin"): Promise<File> {
    sequence += 1;
    const file = FileSystem.createFile(`${root.uri}${sequence}.${extension}`);
    await file.writeBytes(pattern(length, sequence));

    return file;
  }

  beforeEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  afterEach(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  // Support

  it("reports support on iOS and on Android API 34 and later", () => {
    const expected = Platform.OS === "ios" || Number(Platform.Version) >= 34;
    expect(Network.supportsBackgroundUploads).toBe(expected);
  });

  // The request, as upload sends it

  it("resolves a 201 reply with its status and headers and no body, after sending the file's bytes as upload does", async () => {
    const file = await source(1024 * 1024 + 17);
    const id = backgroundId("created");
    const record = recordId("created");

    const result = await Network.backgroundUpload(
      file,
      uploadUrl(record, "status=201&location=%2Ffiles%2F17"),
      { id },
    );

    expect(result.status).toBe(201);
    expect(result.headers.location).toBe("/files/17");
    expect(Object.keys(result).sort()).toEqual(["headers", "status"]);

    for (const name of Object.keys(result.headers)) {
      expect(name).toBe(name.toLowerCase());
    }

    const received = await uploadSummary(record);
    expect(received.method).toBe("POST");
    expect(received.size).toBe(1024 * 1024 + 17);
    expect(received.sha256).toBe(await file.hash("sha256"));
    expect(received.parts).toBeNull();
    const { foreground, background } = await sentBoth(file, {});
    expect(background.contentType).toBe(foreground.contentType);
    expect(background.headers["content-length"]).toBe(foreground.headers["content-length"]);
    // Nothing is left, and the id is free again.
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
    expect((await Network.backgroundUpload(file, `${BASE}/upload`, { id })).status).toBe(200);
  });

  it("sends the request upload sends for a multipart body, PUT, headers and a content type", async () => {
    const file = await source(200 * 1024 + 3);

    const { foreground, background } = await sentBoth(file, {
      method: "PUT",
      headers: { Authorization: "Bearer token-123", "X-Test": "value" },
      mimeType: "image/png",
      body: {
        type: "multipart",
        fieldName: "upload",
        fields: { caption: "caf\u00e9", album: "a" },
      },
    });

    expect(background.method).toBe("PUT");
    expect(background.headers.authorization).toBe("Bearer token-123");
    expect(background.headers["x-test"]).toBe("value");
    expect(background.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(background.size).toBe(foreground.size);
    expect(background.headers["content-length"]).toBe(foreground.headers["content-length"]);
    expect(background.parts).toEqual(foreground.parts);
    expect(background.parts?.at(-1)?.sha256).toBe(await file.hash("sha256"));
  });

  it("resolves a 500 reply with its status, and the server saw one request", async () => {
    const record = recordId("server-error");

    const result = await Network.backgroundUpload(
      await source(4096),
      uploadUrl(record, "status=500"),
      { id: backgroundId("server-error") },
    );

    expect(result.status).toBe(500);
    expect((await uploadRequests(record)).length).toBe(1);
    expect(await snapshots()).toBe(0);
  });

  it("resolves with the reply when the connection drops inside the reply", async () => {
    const record = recordId("cut-reply");

    const result = await Network.backgroundUpload(
      await source(4096),
      uploadUrl(record, "status=201&cutReply=1"),
      { id: backgroundId("cut-reply") },
    );

    expect(result.status).toBe(201);
    const requests = await uploadRequests(record);
    // A reply ends the upload, so the library sends nothing after it. On iOS the system may
    // send again by itself; the log line is the evidence.
    console.log(`background upload whose reply was cut: ${requests.length} request(s)`);

    if (Platform.OS === "android") {
      expect(requests.length).toBe(1);
    }

    expect(await snapshots()).toBe(0);
  });

  it("sends no cookie of the app's shared store, as upload sends none", async () => {
    // fetch stores the cookie in the app's shared cookie store for the fixture server's host.
    await fetch(`${BASE}/set-cookie`);

    try {
      const echoed = parse(
        RequestHeadersSchema,
        await (await fetch(`${BASE}/echo-headers`)).json(),
      );

      const stored = String(echoed.cookie ?? "").includes("nfm-test=1");
      console.log(`shared cookie store kept the fixture cookie: ${stored}`);

      // The background session would read this store; the check proves nothing without it.
      if (Platform.OS === "ios") {
        expect(stored).toBe(true);
      }

      const { foreground, background } = await sentBoth(await source(64), {});
      expect(foreground.headers.cookie).toBeUndefined();
      expect(background.headers.cookie).toBeUndefined();
    } finally {
      await fetch(`${BASE}/set-cookie?clear=1`);
    }
  });

  it("reports progress from zero with the body's total, in order, and a final update before it resolves", async () => {
    const file = await source(SIZE);
    const updates: Array<ByteProgress> = [];
    let resolved = false;
    let finalBeforeResolve = false;

    await Network.backgroundUpload(file, `${BASE}/upload?${SLOW}`, {
      id: backgroundId("progress"),
      onProgress: (progress) => {
        updates.push(progress);
        finalBeforeResolve = progress.bytesDone === SIZE && !resolved;
      },
    });

    resolved = true;
    expect(updates[0]).toEqual({ bytesDone: 0, totalBytes: SIZE });
    expect(finalBeforeResolve).toBe(true);

    for (let index = 1; index < updates.length; index++) {
      expect(updates[index]?.bytesDone).toBeGreaterThanOrEqual(updates[index - 1]?.bytesDone ?? 0);
    }

    for (const update of updates) {
      expect(update.totalBytes).toBe(SIZE);
    }
  });

  // Rejections before anything starts

  it("rejects alreadyExists for an id that still has a record, sends nothing, and frees the id once its outcome is delivered", async () => {
    const id = backgroundId("taken");
    const file = await source(SIZE);

    const { upload: pending } = await parkedUpload("after-first-chunk", () =>
      Network.backgroundUpload(file, `${BASE}/upload`, { id }),
    );

    const record = recordId("taken");
    const error = await rejection(Network.backgroundUpload(file, uploadUrl(record), { id }));
    expect(error.code).toBe("alreadyExists");
    expect(error.message).toContain(id);
    expect(await uploadRequests(record)).toEqual([]);
    expect((await uploadRecordOf(id))?.state).toBe("active");
    releaseUploadHolds();
    expect((await pending).status).toBe(200);
    expect((await Network.backgroundUpload(file, uploadUrl(record), { id })).status).toBe(200);
  });

  it("rejects alreadyExists for an id whose stored outcome was not delivered yet", async () => {
    const id = backgroundId("undelivered");
    const file = await source(4096);

    await parkedUploadWithNoWaiter(id, () =>
      Network.backgroundUpload(file, `${BASE}/upload`, { id }),
    );

    releaseUploadHolds();
    await storedUpload(id, "completed");
    const record = recordId("undelivered");
    const error = await rejection(Network.backgroundUpload(file, uploadUrl(record), { id }));
    expect(error.code).toBe("alreadyExists");
    expect(await uploadRequests(record)).toEqual([]);
    expect((await uploadRecordOf(id))?.state).toBe("completed");
  });

  it("starts a background download under the id of a background upload, and each list shows its own record", async () => {
    const id = backgroundId("shared-id");
    await NetworkTestHooks.resetBackgroundDownloads();

    try {
      const { upload } = await parkedUpload("after-first-chunk", async () =>
        Network.backgroundUpload(await source(4096), `${BASE}/upload`, { id }),
      );

      const destination = FileSystem.createFile(`${root.uri}shared-id.bin`);

      const { download } = await parked("after-first-chunk", () =>
        Network.backgroundDownload(`${BASE}/fixture/${SIZE}`, destination, { id }),
      );

      expect((await uploadRecordOf(id))?.state).toBe("active");
      expect((await recordOf(id))?.state).toBe("active");
      releaseUploadHolds();
      NetworkTestHooks.releaseBackgroundDownloadHolds();
      expect((await upload).status).toBe(200);
      await expectFixture(await download, SIZE);
    } finally {
      await NetworkTestHooks.resetBackgroundDownloads();
    }
  });

  it("rejects invalidArgument for an empty id and for a URL that is not http or https, and leaves no record", async () => {
    const file = await source(16);
    const empty = await rejection(Network.backgroundUpload(file, `${BASE}/upload`, { id: "" }));
    expect(empty.code).toBe("invalidArgument");
    const id = backgroundId("bad-url");

    for (const url of ["", "not a url", "ftp://example.com/x", "/upload"]) {
      expect((await rejection(Network.backgroundUpload(file, url, { id }))).code).toBe(
        "invalidArgument",
      );
    }

    expect(await Network.pendingBackgroundUploads()).toEqual([]);
    expect(await snapshots()).toBe(0);
  });

  it("rejects invalidArgument for a Directory or a foreign object, and leaves no record", async () => {
    const id = backgroundId("not-a-file");
    const entry: FileSystemEntry = root;
    // SAFETY: a Directory where a File belongs, to check the runtime rejection.
    const directory = entry as File;
    // SAFETY: an object with File's prototype but no native file; the start must reject it.
    const foreign = Object.create(File.prototype) as File;

    for (const file of [directory, foreign]) {
      expect((await rejection(Network.backgroundUpload(file, `${BASE}/upload`, { id }))).code).toBe(
        "invalidArgument",
      );
    }

    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("rejects notFound for a missing file, sends nothing, and leaves no record or snapshot", async () => {
    sequence += 1;
    const missing = FileSystem.createFile(`${root.uri}missing-${sequence}.bin`);
    const id = backgroundId("missing");
    const record = recordId("missing");
    const error = await rejection(Network.backgroundUpload(missing, uploadUrl(record), { id }));
    expect(error.code).toBe("notFound");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await uploadRequests(record)).toEqual([]);
    expect(await snapshots()).toBe(0);
  });

  it("rejects invalidArgument while the app is not the foreground app, and leaves no record", async () => {
    const file = await source(64);
    const id = backgroundId("background");
    const record = recordId("background");
    NetworkTestHooks.simulateBackgroundApp(true);

    try {
      const error = await rejection(Network.backgroundUpload(file, uploadUrl(record), { id }));
      expect(error.code).toBe("invalidArgument");
      expect(await uploadRecordOf(id)).toBeUndefined();
      expect(await uploadRequests(record)).toEqual([]);
      expect(await snapshots()).toBe(0);
    } finally {
      NetworkTestHooks.simulateBackgroundApp(false);
    }

    // Back in the foreground the same call starts.
    expect((await Network.backgroundUpload(file, uploadUrl(record), { id })).status).toBe(200);
  });

  it("starts nothing for an aborted signal, and leaves no record or snapshot", async () => {
    const id = backgroundId("pre-aborted");
    const record = recordId("pre-aborted");

    const error = await rejection(
      Network.backgroundUpload(await source(64), uploadUrl(record), {
        id,
        signal: abortedSignal(),
      }),
    );

    expect(error.code).toBe("cancelled");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await uploadRequests(record)).toEqual([]);
    expect(await snapshots()).toBe(0);
  });

  // The snapshot

  it("sends the original bytes when the file is removed after the first progress update", async () => {
    const file = await source(SIZE);
    const digest = await file.hash("sha256");
    const record = recordId("removed-source");

    const { upload: pending } = await parkedUpload("after-first-chunk", () =>
      Network.backgroundUpload(file, uploadUrl(record), { id: backgroundId("removed-source") }),
    );

    expect(await snapshots()).toBe(1);
    await file.remove();
    releaseUploadHolds();
    expect((await pending).status).toBe(200);
    const received = await uploadSummary(record);
    expect(received.size).toBe(SIZE);
    expect(received.sha256).toBe(digest);
    expect(await snapshots()).toBe(0);
  });

  // List and attach

  it("lists an active record while an upload runs, and no record once its outcome was delivered", async () => {
    const id = backgroundId("listed");
    const url = `${BASE}/upload?${SLOW}`;

    const { upload: pending } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(SIZE), url, { id }),
    );

    expect(await uploadRecordOf(id)).toEqual({ id, url, state: "active" });
    releaseUploadHolds();
    await pending;
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await Network.pendingBackgroundUploads()).toEqual([]);
  });

  it("attaches to an active upload, reports progress and resolves with the reply", async () => {
    const id = backgroundId("attach-active");

    const { upload: pending } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?status=202&${SLOW}`, { id }),
    );

    const updates: Array<ByteProgress> = [];

    const attached = Network.attachBackgroundUpload(id, {
      onProgress: (progress) => updates.push(progress),
    });

    releaseUploadHolds();
    expect((await attached).status).toBe(202);
    expect((await pending).status).toBe(202);
    expect(updates.length).toBeGreaterThanOrEqual(1);
    expect(updates.at(-1)).toEqual({ bytesDone: SIZE, totalBytes: SIZE });
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("settles every promise waiting on one id with the same outcome", async () => {
    const id = backgroundId("shared");

    const { upload: pending } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?status=201`, { id }),
    );

    const first = Network.attachBackgroundUpload(id);
    const second = Network.attachBackgroundUpload(id);
    releaseUploadHolds();
    const results = await Promise.all([pending, first, second]);
    expect(results.map((result) => result.status)).toEqual([201, 201, 201]);
    expect(await uploadRecordOf(id)).toBeUndefined();
  });

  it("attaches to a stored completed outcome at once, then forgets the record", async () => {
    const id = backgroundId("stored-completed");
    const url = `${BASE}/upload?status=201&location=%2Ffiles%2F1`;

    await parkedUploadWithNoWaiter(id, async () =>
      Network.backgroundUpload(await source(4096), url, { id }),
    );

    releaseUploadHolds();
    expect(await storedUpload(id, "completed")).toEqual({ id, url, state: "completed" });
    // The snapshot is gone once the upload ended; only the status and headers wait (ADR 0036).
    expect(await snapshots()).toBe(0);
    const result = await Network.attachBackgroundUpload(id);
    expect(result.status).toBe(201);
    expect(result.headers.location).toBe("/files/1");
    expect(Object.keys(result).sort()).toEqual(["headers", "status"]);
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("notFound");
  });

  it("attaches to a stored failed outcome with its code, then forgets the record", async () => {
    const id = backgroundId("stored-failed");
    const record = recordId("stored-failed");
    // A hold that times out fails the upload ioError, the same way on both platforms.
    NetworkTestHooks.holdNextBackgroundUpload("after-first-chunk", 3000);

    Network.backgroundUpload(await source(4096), uploadUrl(record), { id }).catch(() => {});

    await NetworkTestHooks.awaitBackgroundUploadHold("after-first-chunk", 30_000);
    await NetworkTestHooks.detachBackgroundUploadWaiters(id);
    await storedUpload(id, "failed");
    expect(await snapshots()).toBe(0);
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("ioError");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect((await rejection(Network.attachBackgroundUpload(id))).code).toBe("notFound");
    expect(await uploadRequests(record)).toEqual([]);
  });

  it("rejects notFound when attaching to an unknown id", async () => {
    const error = await rejection(Network.attachBackgroundUpload(backgroundId("unknown")));
    expect(error.code).toBe("notFound");
  });

  it("cancels an active upload when the attach signal is already aborted", async () => {
    const id = backgroundId("attach-aborted");

    const { upload: pending } = await parkedUpload("after-first-chunk", async () =>
      Network.backgroundUpload(await source(SIZE), `${BASE}/upload?${SLOW}`, { id }),
    );

    const attached = Network.attachBackgroundUpload(id, { signal: abortedSignal() });
    attached.catch(() => {});
    releaseUploadHolds();
    expect((await rejection(attached)).code).toBe("cancelled");
    expect((await rejection(pending)).code).toBe("cancelled");
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("resolves a stored completed outcome even when the attach signal is already aborted", async () => {
    const id = backgroundId("attach-aborted-done");

    await parkedUploadWithNoWaiter(id, async () =>
      Network.backgroundUpload(await source(4096), `${BASE}/upload`, { id }),
    );

    releaseUploadHolds();
    await storedUpload(id, "completed");
    const result = await Network.attachBackgroundUpload(id, { signal: abortedSignal() });
    expect(result.status).toBe(200);
    expect(await uploadRecordOf(id)).toBeUndefined();
  });

  // Cancel

  it("rejects cancelled after an abort on the start mid-upload, with no record or snapshot left", async () => {
    const id = backgroundId("abort-start");
    const record = recordId("abort-start");
    const controller = new AbortController();

    const pending = Network.backgroundUpload(await source(SIZE), slowUploadUrl(record), {
      id,
      signal: controller.signal,
    });

    pending.catch(() => {});
    await bodyArriving(record);
    controller.abort();
    const error = await rejection(pending);
    expect(error.code).toBe("cancelled");
    // Both are already true when the promise rejects (ADR 0017).
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
    // The id is free again.
    expect(
      (await Network.backgroundUpload(await source(16), `${BASE}/upload`, { id })).status,
    ).toBe(200);
  });

  it("rejects cancelled after an abort on an attach mid-upload, with no record or snapshot left", async () => {
    const id = backgroundId("abort-attach");
    const record = recordId("abort-attach");
    const pending = Network.backgroundUpload(await source(SIZE), slowUploadUrl(record), { id });
    pending.catch(() => {});
    await bodyArriving(record);
    const controller = new AbortController();
    const first = Network.attachBackgroundUpload(id);
    const second = Network.attachBackgroundUpload(id, { signal: controller.signal });
    first.catch(() => {});
    second.catch(() => {});
    controller.abort();

    // Every promise waiting on the id gets the same outcome.
    for (const waiting of [second, first, pending]) {
      expect((await rejection(waiting)).code).toBe("cancelled");
    }

    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  it("resolves with the reply when the abort arrives after it", async () => {
    const id = backgroundId("late-abort");
    const controller = new AbortController();

    const { upload: pending } = await parkedUpload("before-settle", async () =>
      Network.backgroundUpload(await source(4096), `${BASE}/upload?status=201`, {
        id,
        signal: controller.signal,
      }),
    );

    controller.abort();
    releaseUploadHolds();
    expect((await pending).status).toBe(201);
    expect(await uploadRecordOf(id)).toBeUndefined();
    expect(await snapshots()).toBe(0);
  });

  // A dropped connection

  it("sends the whole snapshot again after the connection dropped once mid-body, with progress from zero again", async () => {
    const file = await source(SIZE);
    const record = recordId("dropped-once");
    const updates: Array<ByteProgress> = [];

    const result = await Network.backgroundUpload(
      file,
      uploadUrl(record, `dropAfter=${DROP_AFTER}&drops=1&slow=50`),
      { id: backgroundId("dropped-once"), onProgress: (progress) => updates.push(progress) },
    );

    const requests = await uploadRequests(record);
    // The README states who sends again on iOS; the device log names the library's resends.
    console.log(
      `background upload after one dropped connection: ${requests.length} request(s), bytes ${requests.map((request) => request.bytes).join(", ")}; progress ${updates.map((update) => update.bytesDone).join(", ")}`,
    );
    expect(result.status).toBe(200);
    expect(requests.length).toBe(2);
    expect(requests[0]?.dropped).toBe(true);
    expect(requests[1]?.finished).toBe(true);
    expect(requests[1]?.bytes).toBe(SIZE);
    expect((await uploadSummary(record)).sha256).toBe(await file.hash("sha256"));
    const firstSent = updates.findIndex((update) => update.bytesDone > 0);
    expect(firstSent).toBeGreaterThanOrEqual(0);
    expect(updates.slice(firstSent).some((update) => update.bytesDone === 0)).toBe(true);
    expect(await snapshots()).toBe(0);
  });
});
