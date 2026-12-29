const consumer = require("react-native-nitro-file-manager");

const {
  Network,
  NetworkClient,
  FileSystemError,
  createMockFile,
  createMockNetwork,
  replayTransfer,
} = require("react-native-nitro-file-manager/mock");

beforeEach(() => {
  Object.assign(Network, createMockNetwork());
});

test("network mocks are strict, independent and exported from the consumer package", async () => {
  expect(consumer.Network).toBe(Network);
  expect(NetworkClient).toEqual(expect.any(Function));
  const first = createMockNetwork();
  const second = createMockNetwork();
  const file = createMockFile("file:///mock/cache/a.bin");
  expect(first.download).not.toBe(second.download);
  await expect(first.download("https://x.test/a", file)).rejects.toThrow(
    "Network.download is not configured",
  );
  await expect(first.upload(file, "https://x.test/u")).rejects.toThrow(
    "Network.upload is not configured",
  );
  await expect(first.resumeDownload("data")).rejects.toThrow(
    "Network.resumeDownload is not configured",
  );
  await expect(first.discardResumeData("data")).rejects.toThrow(
    "Network.discardResumeData is not configured",
  );
  expect(second.download).not.toHaveBeenCalled();
});

test("an unconfigured transfer rejects cancelled for an aborted signal", async () => {
  const file = createMockFile("file:///mock/cache/a.bin");

  await expect(
    Network.download("https://x.test/a", file, { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "cancelled" });

  await expect(
    Network.upload(file, "https://x.test/u", { signal: AbortSignal.abort() }),
  ).rejects.toBeInstanceOf(FileSystemError);
});

test("replayTransfer plays progress in order before it resolves", async () => {
  const file = createMockFile("file:///mock/cache/report.pdf");

  const progress = [
    { bytesDone: 5, totalBytes: 10 },
    { bytesDone: 10, totalBytes: 10 },
  ];

  Network.download.mockImplementation((_url, _to, options) =>
    replayTransfer(options, { progress, result: file }),
  );
  const seen = [];

  const result = await Network.download("https://x.test/a", file, {
    onProgress: (update) => seen.push(update),
  });

  expect(result).toBe(file);
  expect(seen).toEqual(progress);
});

test("replayTransfer gives resume data before the progress", async () => {
  const file = createMockFile("file:///mock/cache/model.bin");
  const events = [];

  const listeners = {
    onResumeData: (data) => events.push(data),
    onProgress: (update) => events.push(update.bytesDone),
  };

  Network.download.mockImplementation((_url, _to, options) =>
    replayTransfer(options, { resumeData: "first", progress: [{ bytesDone: 5 }], result: file }),
  );
  await Network.download("https://x.test/a", file, { resumable: true, ...listeners });

  Network.resumeDownload.mockImplementation((_data, options) =>
    replayTransfer(options, { resumeData: "second", progress: [{ bytesDone: 9 }], result: file }),
  );
  await Network.resumeDownload("first", listeners);
  expect(events).toEqual(["first", 5, "second", 9]);
});

test("replayTransfer gives no resume data for an aborted signal", async () => {
  const given = [];

  await expect(
    replayTransfer(
      { signal: AbortSignal.abort(), onResumeData: (data) => given.push(data) },
      { resumeData: "never", result: createMockFile("file:///mock/cache/a.bin") },
    ),
  ).rejects.toMatchObject({ code: "cancelled" });

  expect(given).toEqual([]);
});

test("replayTransfer stops progress and rejects cancelled when aborted mid-transfer", async () => {
  const controller = new AbortController();
  const seen = [];
  Network.upload.mockImplementation((_file, _url, options) =>
    replayTransfer(options, {
      progress: [{ bytesDone: 1 }, { bytesDone: 2 }, { bytesDone: 3 }],
      result: { status: 200, headers: {}, body: "" },
    }),
  );

  const upload = Network.upload(createMockFile("file:///a"), "https://x.test/u", {
    signal: controller.signal,
    onProgress: (update) => {
      seen.push(update);
      controller.abort();
    },
  });

  await expect(upload).rejects.toMatchObject({ code: "cancelled" });
  expect(seen).toEqual([{ bytesDone: 1 }]);
});

test("replayTransfer rejects with a configured error after the progress", async () => {
  const error = new FileSystemError("networkError", "Connection lost", {
    resumeData: "resume-me",
  });

  const seen = [];
  Network.resumeDownload.mockImplementation((_data, options) =>
    replayTransfer(options, { progress: [{ bytesDone: 4 }], error }),
  );
  await expect(
    Network.resumeDownload("data", { onProgress: (update) => seen.push(update) }),
  ).rejects.toBe(error);
  expect(seen).toEqual([{ bytesDone: 4 }]);
  expect(error.resumeData).toBe("resume-me");
});

test("background download mocks: the flag, a pending list a test can fill, and strict requests", async () => {
  const file = createMockFile("file:///mock/cache/video.mp4");
  expect(Network.supportsBackgroundDownloads).toBe(true);
  Network.supportsBackgroundDownloads = false;
  expect(Network.supportsBackgroundDownloads).toBe(false);
  expect(createMockNetwork().supportsBackgroundDownloads).toBe(true);
  await expect(Network.pendingBackgroundDownloads()).resolves.toEqual([]);
  const records = [{ id: "video-1", url: "https://x.test/video", state: "completed" }];
  Network.pendingBackgroundDownloads.mockResolvedValue(records);
  await expect(Network.pendingBackgroundDownloads()).resolves.toBe(records);
  await expect(Network.backgroundDownload("https://x.test/a", file, { id: "a" })).rejects.toThrow(
    "Network.backgroundDownload is not configured",
  );
  await expect(Network.attachBackgroundDownload("a")).rejects.toThrow(
    "Network.attachBackgroundDownload is not configured",
  );
});

test("an unconfigured background download rejects cancelled for an aborted signal, an attach does not", async () => {
  const file = createMockFile("file:///mock/cache/video.mp4");

  await expect(
    Network.backgroundDownload("https://x.test/a", file, { id: "a", signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "cancelled" });

  // The real attach leaves an aborted signal to native: a finished download still resolves.
  Network.attachBackgroundDownload.mockResolvedValue(file);
  await expect(
    Network.attachBackgroundDownload("a", { signal: AbortSignal.abort() }),
  ).resolves.toBe(file);
});

test("replayTransfer plays a background download and an attach: progress, then the outcome", async () => {
  const file = createMockFile("file:///mock/cache/video.mp4");

  const progress = [
    { bytesDone: 4, totalBytes: 8 },
    { bytesDone: 8, totalBytes: 8 },
  ];

  Network.backgroundDownload.mockImplementation((_url, _to, options) =>
    replayTransfer(options, { progress, result: file }),
  );
  const started = [];

  const result = await Network.backgroundDownload("https://x.test/video", file, {
    id: "video-1",
    onProgress: (update) => started.push(update),
  });

  expect(result).toBe(file);
  expect(started).toEqual(progress);

  const error = new FileSystemError("httpError", "HTTP 404", { status: 404 });
  Network.attachBackgroundDownload.mockImplementation((_id, options) =>
    replayTransfer(options, { progress: [{ bytesDone: 1 }], error }),
  );
  const attached = [];
  await expect(
    Network.attachBackgroundDownload("video-2", { onProgress: (update) => attached.push(update) }),
  ).rejects.toBe(error);
  expect(attached).toEqual([{ bytesDone: 1 }]);
  expect(error.status).toBe(404);
});

test("replayTransfer cancels an attach whose signal is already aborted, as an active download is", async () => {
  Network.attachBackgroundDownload.mockImplementation((_id, options) =>
    replayTransfer(options, {
      progress: [{ bytesDone: 1 }],
      result: createMockFile("file:///mock/cache/video.mp4"),
    }),
  );
  const seen = [];
  await expect(
    Network.attachBackgroundDownload("video-1", {
      signal: AbortSignal.abort(),
      onProgress: (update) => seen.push(update),
    }),
  ).rejects.toMatchObject({ code: "cancelled" });
  expect(seen).toEqual([]);
});

test("background upload mocks: the flag, a pending list a test can fill, and strict requests", async () => {
  const file = createMockFile("file:///mock/cache/photo.png");
  expect(Network.supportsBackgroundUploads).toBe(true);
  Network.supportsBackgroundUploads = false;
  expect(Network.supportsBackgroundUploads).toBe(false);
  expect(createMockNetwork().supportsBackgroundUploads).toBe(true);
  await expect(Network.pendingBackgroundUploads()).resolves.toEqual([]);
  const records = [{ id: "photo-1", url: "https://x.test/photos", state: "completed" }];
  Network.pendingBackgroundUploads.mockResolvedValue(records);
  await expect(Network.pendingBackgroundUploads()).resolves.toBe(records);
  await expect(Network.backgroundUpload(file, "https://x.test/u", { id: "a" })).rejects.toThrow(
    "Network.backgroundUpload is not configured",
  );
  await expect(Network.attachBackgroundUpload("a")).rejects.toThrow(
    "Network.attachBackgroundUpload is not configured",
  );
});

test("an unconfigured background upload rejects cancelled for an aborted signal, an attach does not", async () => {
  const file = createMockFile("file:///mock/cache/photo.png");

  await expect(
    Network.backgroundUpload(file, "https://x.test/u", { id: "a", signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "cancelled" });

  // The real attach leaves an aborted signal to native: an upload whose reply arrived resolves.
  const reply = { status: 201, headers: {} };
  Network.attachBackgroundUpload.mockResolvedValue(reply);
  await expect(Network.attachBackgroundUpload("a", { signal: AbortSignal.abort() })).resolves.toBe(
    reply,
  );
});

test("replayTransfer plays a background upload and an attach: progress, then the outcome", async () => {
  const file = createMockFile("file:///mock/cache/photo.png");
  const reply = { status: 201, headers: { location: "/photos/1" } };

  const progress = [
    { bytesDone: 0, totalBytes: 8 },
    { bytesDone: 8, totalBytes: 8 },
  ];

  Network.backgroundUpload.mockImplementation((_file, _url, options) =>
    replayTransfer(options, { progress, result: reply }),
  );
  const started = [];

  await expect(
    Network.backgroundUpload(file, "https://x.test/photos", {
      id: "photo-1",
      onProgress: (update) => started.push(update),
    }),
  ).resolves.toBe(reply);

  expect(started).toEqual(progress);

  const error = new FileSystemError("networkError", "The connection failed");
  Network.attachBackgroundUpload.mockImplementation((_id, options) =>
    replayTransfer(options, { progress: [{ bytesDone: 1, totalBytes: 8 }], error }),
  );
  const attached = [];
  await expect(
    Network.attachBackgroundUpload("photo-2", { onProgress: (update) => attached.push(update) }),
  ).rejects.toBe(error);
  expect(attached).toEqual([{ bytesDone: 1, totalBytes: 8 }]);
});
