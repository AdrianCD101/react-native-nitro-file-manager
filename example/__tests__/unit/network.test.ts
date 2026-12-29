import { expect } from "@jest/globals";

import { Directory } from "../../../src/Directory";
import { FileSystemError } from "../../../src/errors/FileSystemError";
import { File } from "../../../src/File";
import type { FileSystemEntry } from "../../../src/FileSystemEntry";
import { NetworkClient } from "../../../src/NetworkClient";
import type { Directory as DirectorySpec } from "../../../src/specs/Directory.nitro";
import type { File as FileSpec } from "../../../src/specs/File.nitro";
import type { FileSystemEntry as FileSystemEntrySpec } from "../../../src/specs/FileSystemEntry.nitro";
import type { Network as NetworkSpec } from "../../../src/specs/Network.nitro";
import type { TransferOperation } from "../../../src/specs/TransferOperation.nitro";
import type { BackgroundTransferNotificationOptions } from "../../../src/types/BackgroundTransferNotificationOptions";
import type { ByteProgress } from "../../../src/types/ByteProgress";

// Unconfigured native methods reject with a native-formatted message, as the HybridObjects do.

type HybridMembers = Pick<
  FileSystemEntrySpec,
  "__type" | "name" | "toString" | "equals" | "dispose"
>;

function stub<M extends (...args: Array<never>) => void>(
  implementation: (...args: Parameters<M>) => ReturnType<M>,
): jest.Mock<ReturnType<M>, Parameters<M>> {
  return jest.fn<ReturnType<M>, Parameters<M>>(implementation);
}

function hybrid(name: string): jest.Mocked<HybridMembers> {
  return {
    __type: `HybridObject<${name}>`,
    name,
    toString: stub<HybridMembers["toString"]>(() => `[HybridObject ${name}]`),
    equals: stub<HybridMembers["equals"]>(() => false),
    dispose: stub<HybridMembers["dispose"]>(() => {}),
  };
}

function fakeEntry(uri: string, isDirectory: boolean): jest.Mocked<FileSystemEntrySpec> {
  return {
    ...hybrid(isDirectory ? "Directory" : "File"),
    uri,
    basename: uri.replace(/\/+$/, "").split("/").pop() ?? "",
    exists: true,
    isDirectory,
    modificationTime: 1,
    parentUri: "file:///root/",
    create: stub<FileSystemEntrySpec["create"]>(() => {}),
    info: stub<FileSystemEntrySpec["info"]>(() => ({
      uri,
      basename: uri.replace(/\/+$/, "").split("/").pop() ?? "",
      exists: true,
      isDirectory,
    })),
    remove: stub<FileSystemEntrySpec["remove"]>(async () => {}),
    copy: stub<FileSystemEntrySpec["copy"]>(async () => {}),
    move: stub<FileSystemEntrySpec["move"]>(async () => {}),
    rename: stub<FileSystemEntrySpec["rename"]>(async () => {}),
    watch: stub<FileSystemEntrySpec["watch"]>(() => {
      throw new Error("unknown: not used");
    }),
    touch: stub<FileSystemEntrySpec["touch"]>(() => {}),
  };
}

function fakeFile(uri: string): jest.Mocked<FileSpec> {
  return {
    ...fakeEntry(uri, false),
    size: 4,
    type: "text/plain",
    open: stub<FileSpec["open"]>(() => {
      throw new Error("unknown: not used");
    }),
    openSequential: stub<FileSpec["openSequential"]>(() => {
      throw new Error("unknown: not used");
    }),
    text: stub<FileSpec["text"]>(async () => "text"),
    base64: stub<FileSpec["base64"]>(async () => "dGV4dA=="),
    bytes: stub<FileSpec["bytes"]>(async () => new ArrayBuffer(4)),
    writeText: stub<FileSpec["writeText"]>(async () => {}),
    writeBase64: stub<FileSpec["writeBase64"]>(async () => {}),
    writeBytes: stub<FileSpec["writeBytes"]>(async () => {}),
    hash: stub<FileSpec["hash"]>(async () => "abc"),
    readCaptureDateTags: stub<FileSpec["readCaptureDateTags"]>(async () => ({})),
    readCaptureLocation: stub<FileSpec["readCaptureLocation"]>(async () => undefined),
    contentUri: stub<FileSpec["contentUri"]>(() => "content://provider/a.txt"),
  };
}

function fakeDirectory(uri: string): jest.Mocked<DirectorySpec> {
  return {
    ...fakeEntry(uri, true),
    getSize: stub<DirectorySpec["getSize"]>(async () => 0),
    list: stub<DirectorySpec["list"]>(async () => {
      throw new Error("unknown: not used");
    }),
    listInfo: stub<DirectorySpec["listInfo"]>(async () => []),
    createFile: stub<DirectorySpec["createFile"]>((name) => fakeFile(`${uri}${name}`)),
    createDirectory: stub<DirectorySpec["createDirectory"]>((name) =>
      fakeDirectory(`${uri}${name}/`),
    ),
  };
}

type FakeOperation = jest.Mocked<TransferOperation> & {
  httpStatus: number | undefined;
  resumeData: string | undefined;
};

function fakeOperation(): FakeOperation {
  return {
    ...hybrid("TransferOperation"),
    cancel: stub<TransferOperation["cancel"]>(() => {}),
    httpStatus: undefined,
    resumeData: undefined,
  };
}

function fakeNetwork(
  operation: FakeOperation = fakeOperation(),
  supportsBackgroundDownloads = true,
  supportsBackgroundUploads = true,
) {
  const native: jest.Mocked<NetworkSpec> = {
    ...hybrid("Network"),
    createOperation: stub<NetworkSpec["createOperation"]>(() => operation),
    download: stub<NetworkSpec["download"]>(async () => {
      throw new Error("unknown: download not configured");
    }),
    resumeDownload: stub<NetworkSpec["resumeDownload"]>(async () => {
      throw new Error("unknown: resumeDownload not configured");
    }),
    discardResumeData: stub<NetworkSpec["discardResumeData"]>(async () => {}),
    upload: stub<NetworkSpec["upload"]>(async () => {
      throw new Error("unknown: upload not configured");
    }),
    supportsBackgroundDownloads,
    backgroundDownload: stub<NetworkSpec["backgroundDownload"]>(async () => {
      throw new Error("unknown: backgroundDownload not configured");
    }),
    pendingBackgroundDownloads: stub<NetworkSpec["pendingBackgroundDownloads"]>(async () => []),
    attachBackgroundDownload: stub<NetworkSpec["attachBackgroundDownload"]>(async () => {
      throw new Error("unknown: attachBackgroundDownload not configured");
    }),
    supportsBackgroundUploads,
    backgroundUpload: stub<NetworkSpec["backgroundUpload"]>(async () => {
      throw new Error("unknown: backgroundUpload not configured");
    }),
    pendingBackgroundUploads: stub<NetworkSpec["pendingBackgroundUploads"]>(async () => []),
    attachBackgroundUpload: stub<NetworkSpec["attachBackgroundUpload"]>(async () => {
      throw new Error("unknown: attachBackgroundUpload not configured");
    }),
  };

  return { native, operation, network: NetworkClient.fromNative(native) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;

  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
}

async function rejection(promise: Promise<unknown>): Promise<FileSystemError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw error;
  }

  throw new Error("expected a rejection");
}

describe("FileSystemError transfer details", () => {
  it("carries the status and resume data it is given, and none by default", () => {
    const error = new FileSystemError("httpError", "HTTP 403", {
      status: 403,
      resumeData: "opaque",
    });

    expect(error.message).toBe("httpError: HTTP 403");
    expect(error.status).toBe(403);
    expect(error.resumeData).toBe("opaque");
    expect(new FileSystemError("ioError", "x").status).toBeUndefined();
    expect(new FileSystemError("ioError", "x").resumeData).toBeUndefined();
  });
});

describe("Network.download", () => {
  it("sends the URL, the destination and only the native options, and wraps the file", async () => {
    const { native, operation, network } = fakeNetwork();
    const downloaded = fakeFile("file:///root/report.pdf");
    native.download.mockResolvedValue(downloaded);
    const destination = Directory.fromNative(fakeDirectory("file:///root/"));

    const file = await network.download("https://example.com/report.pdf", destination, {
      headers: { Authorization: "Bearer t" },
      overwrite: true,
      resumable: true,
    });

    expect(file).toBeInstanceOf(File);
    expect(file.uri).toBe("file:///root/report.pdf");
    expect(native.download).toHaveBeenCalledWith(
      operation,
      "https://example.com/report.pdf",
      { entry: expect.objectContaining({ uri: "file:///root/" }) },
      { headers: { Authorization: "Bearer t" }, overwrite: true, resumable: true },
      undefined,
      undefined,
    );
  });

  it("starts nothing for an aborted signal", async () => {
    const { native, network } = fakeNetwork();
    const destination = File.fromNative(fakeFile("file:///root/a.bin"));

    const error = await rejection(
      network.download("https://example.com/a", destination, { signal: AbortSignal.abort() }),
    );

    expect(error.code).toBe("cancelled");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.download).not.toHaveBeenCalled();
  });

  it("cancels the native operation on abort and attaches the resume data native kept", async () => {
    const { native, operation, network } = fakeNetwork();
    const pending = deferred<FileSpec>();
    native.download.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");

    const download = network.download(
      "https://example.com/a",
      File.fromNative(fakeFile("file:///root/a.bin")),
      { resumable: true, signal: controller.signal },
    );

    await Promise.resolve();
    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    operation.resumeData = "resume-me";
    pending.reject(new Error("cancelled: Download was cancelled"));
    const error = await rejection(download);
    expect(error.code).toBe("cancelled");
    expect(error.message).toBe("cancelled: Download was cancelled");
    expect(error.resumeData).toBe("resume-me");
    expect(error.status).toBeUndefined();
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("lifts the HTTP status native recorded onto an httpError", async () => {
    const { native, operation, network } = fakeNetwork();

    native.download.mockImplementation(async () => {
      operation.httpStatus = 404;
      throw new Error("httpError: HTTP 404");
    });

    const error = await rejection(
      network.download("https://example.com/a", File.fromNative(fakeFile("file:///root/a"))),
    );

    expect(error.code).toBe("httpError");
    expect(error.status).toBe(404);
    expect(error.resumeData).toBeUndefined();
    expect(error.message).toBe("httpError: HTTP 404");
  });

  it("forwards progress until the download settles and drops later updates", async () => {
    const { native, network } = fakeNetwork();
    let report: ((progress: ByteProgress) => void) | undefined;

    native.download.mockImplementation(async (_operation, _url, _to, _request, onProgress) => {
      report = onProgress;
      onProgress?.({ bytesDone: 5, totalBytes: undefined });

      return fakeFile("file:///root/a");
    });

    const updates: Array<ByteProgress> = [];

    await network.download("https://example.com/a", File.fromNative(fakeFile("file:///root/a")), {
      onProgress: (progress) => updates.push(progress),
    });

    report?.({ bytesDone: 9, totalBytes: undefined });
    expect(updates).toEqual([{ bytesDone: 5, totalBytes: undefined }]);
  });

  it("forwards resume data until the download settles and drops a later one", async () => {
    const { native, network } = fakeNetwork();
    let report: ((resumeData: string) => void) | undefined;

    native.download.mockImplementation(
      async (_operation, _url, _to, _request, _onProgress, onResumeData) => {
        report = onResumeData;
        onResumeData?.("resume-me");

        return fakeFile("file:///root/a");
      },
    );

    const given: Array<string> = [];

    await network.download("https://example.com/a", File.fromNative(fakeFile("file:///root/a")), {
      resumable: true,
      onResumeData: (data) => given.push(data),
    });

    report?.("late");
    expect(given).toEqual(["resume-me"]);
  });

  it("rejects invalidArgument for a destination this library did not create", async () => {
    const { native, network } = fakeNetwork();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no native file, so the wrapper must reject it
    const foreign = Object.create(File.prototype) as File;
    const error = await rejection(network.download("https://example.com/a", foreign));
    expect(error.code).toBe("invalidArgument");
    expect(native.download).not.toHaveBeenCalled();
  });
});

describe("Network.resumeDownload and discardResumeData", () => {
  it("sends the resume data with the new URL and headers", async () => {
    const { native, operation, network } = fakeNetwork();
    native.resumeDownload.mockResolvedValue(fakeFile("file:///root/a.bin"));

    const file = await network.resumeDownload("data", {
      url: "https://example.com/signed?sig=2",
      headers: { "X-Key": "1" },
    });

    expect(file.uri).toBe("file:///root/a.bin");
    expect(native.resumeDownload).toHaveBeenCalledWith(
      operation,
      "data",
      { url: "https://example.com/signed?sig=2", headers: { "X-Key": "1" } },
      undefined,
      undefined,
    );
  });

  it("forwards resume data until the resumed download settles and drops a later one", async () => {
    const { native, network } = fakeNetwork();
    let report: ((resumeData: string) => void) | undefined;

    native.resumeDownload.mockImplementation(
      async (_operation, _data, _request, _onProgress, onResumeData) => {
        report = onResumeData;
        onResumeData?.("second");

        return fakeFile("file:///root/a.bin");
      },
    );

    const given: Array<string> = [];
    await network.resumeDownload("first", { onResumeData: (data) => given.push(data) });
    report?.("late");
    expect(given).toEqual(["second"]);
  });

  it("converts a discard failure to a FileSystemError", async () => {
    const { native, network } = fakeNetwork();
    native.discardResumeData.mockRejectedValue(
      new Error("invalidArgument: Unrecognized resume data"),
    );
    const error = await rejection(network.discardResumeData("nope"));
    expect(error.code).toBe("invalidArgument");
    await expect(fakeNetwork().network.discardResumeData("data")).resolves.toBeUndefined();
  });
});

describe("Network background downloads", () => {
  it("reads the support flag from native", () => {
    expect(fakeNetwork().network.supportsBackgroundDownloads).toBe(true);
    expect(fakeNetwork(fakeOperation(), false).network.supportsBackgroundDownloads).toBe(false);
  });

  it("sends the URL, the destination and only the native options, and wraps the file", async () => {
    const { native, operation, network } = fakeNetwork();
    native.backgroundDownload.mockResolvedValue(fakeFile("file:///root/video.mp4"));
    const destination = Directory.fromNative(fakeDirectory("file:///root/"));
    const onProgress = jest.fn<void, [ByteProgress]>();

    const file = await network.backgroundDownload("https://example.com/video.mp4", destination, {
      id: "video-1",
      headers: { Authorization: "Bearer t" },
      overwrite: true,
      allowMetered: false,
      signal: new AbortController().signal,
      onProgress,
    });

    expect(file).toBeInstanceOf(File);
    expect(file.uri).toBe("file:///root/video.mp4");
    expect(native.backgroundDownload).toHaveBeenCalledWith(
      operation,
      "https://example.com/video.mp4",
      { entry: expect.objectContaining({ uri: "file:///root/" }) },
      {
        id: "video-1",
        headers: { Authorization: "Bearer t" },
        overwrite: true,
        allowMetered: false,
      },
      expect.any(Function),
    );
  });

  it("sends android.notification as the native notification fields", async () => {
    const { native, network } = fakeNetwork();
    native.backgroundDownload.mockResolvedValue(fakeFile("file:///root/report.pdf"));

    await network.backgroundDownload(
      "https://example.com/report.pdf",
      File.fromNative(fakeFile("file:///root/report.pdf")),
      {
        id: "report",
        android: { notification: { title: "Downloading report", description: "Q4 PDF" } },
      },
    );

    expect(native.backgroundDownload.mock.lastCall?.[3]).toEqual({
      id: "report",
      androidNotificationTitle: "Downloading report",
      androidNotificationDescription: "Q4 PDF",
    });
  });

  it.each<[string, BackgroundTransferNotificationOptions]>([
    ["a blank title", { title: "   " }],
    ["an empty description", { description: "" }],
    ["a title with a NUL character", { title: "a\0b" }],
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately mistyped; the wrapper must reject it
    ["a title that is not a string", { title: JSON.parse("42") as string }],
  ])(
    "rejects a download with %s as invalidArgument before any native work",
    async (_case, notification) => {
      const { native, network } = fakeNetwork();

      const error = await rejection(
        network.backgroundDownload(
          "https://example.com/a",
          File.fromNative(fakeFile("file:///root/a.bin")),
          { id: "a", android: { notification } },
        ),
      );

      expect(error.code).toBe("invalidArgument");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native.backgroundDownload).not.toHaveBeenCalled();
    },
  );

  it("starts nothing for an aborted signal", async () => {
    const { native, network } = fakeNetwork();

    const error = await rejection(
      network.backgroundDownload(
        "https://example.com/a",
        File.fromNative(fakeFile("file:///root/a.bin")),
        { id: "a", signal: AbortSignal.abort() },
      ),
    );

    expect(error.code).toBe("cancelled");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.backgroundDownload).not.toHaveBeenCalled();
  });

  it("cancels the native operation when the start is aborted, and native decides the result", async () => {
    const { native, operation, network } = fakeNetwork();
    const pending = deferred<FileSpec>();
    native.backgroundDownload.mockReturnValue(pending.promise);
    const controller = new AbortController();

    const download = network.backgroundDownload(
      "https://example.com/a",
      File.fromNative(fakeFile("file:///root/a.bin")),
      { id: "a", signal: controller.signal },
    );

    await Promise.resolve();
    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    pending.resolve(fakeFile("file:///root/a.bin"));
    expect((await download).uri).toBe("file:///root/a.bin");
  });

  it("lists the records native holds, and converts a listing failure", async () => {
    const { native, network } = fakeNetwork();

    const records = [
      { id: "a", url: "https://example.com/a", state: "active" as const },
      { id: "b", url: "https://example.com/b", state: "failed" as const },
    ];

    native.pendingBackgroundDownloads.mockResolvedValue(records);
    await expect(network.pendingBackgroundDownloads()).resolves.toEqual(records);
    native.pendingBackgroundDownloads.mockRejectedValue(new Error("ioError: Cannot read records"));
    expect((await rejection(network.pendingBackgroundDownloads())).code).toBe("ioError");
  });

  it("attaches by id, forwards progress and wraps the file", async () => {
    const { native, operation, network } = fakeNetwork();

    native.attachBackgroundDownload.mockImplementation(async (_operation, _id, onProgress) => {
      onProgress?.({ bytesDone: 7, totalBytes: 9 });

      return fakeFile("file:///root/a.bin");
    });

    const updates: Array<ByteProgress> = [];

    const file = await network.attachBackgroundDownload("a", {
      onProgress: (progress) => updates.push(progress),
    });

    expect(file).toBeInstanceOf(File);
    expect(file.uri).toBe("file:///root/a.bin");
    expect(updates).toEqual([{ bytesDone: 7, totalBytes: 9 }]);
    expect(native.attachBackgroundDownload).toHaveBeenCalledWith(
      operation,
      "a",
      expect.any(Function),
    );
  });

  it("starts an attach for an aborted signal with a cancelled operation, and native decides", async () => {
    const { native, operation, network } = fakeNetwork();
    const cancelledBeforeAttach: Array<number> = [];

    native.attachBackgroundDownload.mockImplementation(async () => {
      cancelledBeforeAttach.push(operation.cancel.mock.calls.length);

      return fakeFile("file:///root/done.bin");
    });

    // A stored completed outcome still resolves with the file.
    const file = await network.attachBackgroundDownload("done", { signal: AbortSignal.abort() });
    expect(file.uri).toBe("file:///root/done.bin");
    expect(cancelledBeforeAttach).toEqual([1]);
    // An active download is cancelled by native, which rejects.
    native.attachBackgroundDownload.mockRejectedValue(
      new Error("cancelled: Transfer was cancelled"),
    );

    const error = await rejection(
      network.attachBackgroundDownload("active", { signal: AbortSignal.abort() }),
    );

    expect(error.code).toBe("cancelled");
  });

  it("cancels the native operation when an attach is aborted, and removes its listener", async () => {
    const { native, operation, network } = fakeNetwork();
    const pending = deferred<FileSpec>();
    native.attachBackgroundDownload.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    const attach = network.attachBackgroundDownload("a", { signal: controller.signal });
    await Promise.resolve();
    expect(operation.cancel).not.toHaveBeenCalled();
    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    pending.reject(new Error("cancelled: Transfer was cancelled"));
    expect((await rejection(attach)).code).toBe("cancelled");
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("lifts the stored HTTP status onto an attach that rejects httpError", async () => {
    const { native, operation, network } = fakeNetwork();

    native.attachBackgroundDownload.mockImplementation(async () => {
      operation.httpStatus = 503;
      throw new Error("httpError: HTTP 503");
    });

    const error = await rejection(network.attachBackgroundDownload("a"));
    expect(error.code).toBe("httpError");
    expect(error.status).toBe(503);
    expect(error.resumeData).toBeUndefined();
  });

  it("rejects notFound for an unknown id as native reports it", async () => {
    const { native, network } = fakeNetwork();
    native.attachBackgroundDownload.mockRejectedValue(
      new Error("notFound: No background download has this id"),
    );
    expect((await rejection(network.attachBackgroundDownload("nope"))).code).toBe("notFound");
  });
});

describe("Network.upload", () => {
  it("maps a multipart body and leaves a binary body without multipart", async () => {
    const { native, operation, network } = fakeNetwork();
    const reply = { status: 201, headers: { "content-type": "text/plain" }, body: "ok" };
    native.upload.mockResolvedValue(reply);
    const file = File.fromNative(fakeFile("file:///root/photo.png"));

    await expect(
      network.upload(file, "https://example.com/upload", {
        method: "PUT",
        mimeType: "image/png",
        body: { type: "multipart", fieldName: "photo", fields: { album: "a" } },
      }),
    ).resolves.toEqual(reply);

    expect(native.upload).toHaveBeenLastCalledWith(
      operation,
      { entry: expect.objectContaining({ uri: "file:///root/photo.png" }) },
      "https://example.com/upload",
      {
        method: "PUT",
        headers: undefined,
        mimeType: "image/png",
        multipart: { fieldName: "photo", fields: { album: "a" } },
      },
      undefined,
    );

    await network.upload(file, "https://example.com/upload", { body: { type: "binary" } });
    expect(native.upload.mock.lastCall?.[3].multipart).toBeUndefined();
  });

  it("rejects invalidArgument for a Directory without a native call", async () => {
    const { native, network } = fakeNetwork();
    const entry: FileSystemEntry = Directory.fromNative(fakeDirectory("file:///root/"));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory as a File, to test runtime rejection
    const error = await rejection(network.upload(entry as File, "https://x.test/"));
    expect(error.code).toBe("invalidArgument");
    expect(native.upload).not.toHaveBeenCalled();
  });
});

describe("Network background uploads", () => {
  const reply = { status: 201, headers: { location: "/files/1" } };

  it("reads the support flag from native", () => {
    expect(fakeNetwork().network.supportsBackgroundUploads).toBe(true);
    expect(fakeNetwork(fakeOperation(), true, false).network.supportsBackgroundUploads).toBe(false);
  });

  it("sends the file, the URL and only the native options, mapping a multipart body as upload does", async () => {
    const { native, operation, network } = fakeNetwork();
    native.backgroundUpload.mockResolvedValue(reply);
    const file = File.fromNative(fakeFile("file:///root/photo.png"));

    await expect(
      network.backgroundUpload(file, "https://example.com/photos", {
        id: "photo-1",
        allowMetered: false,
        method: "PUT",
        headers: { Authorization: "Bearer t" },
        body: { type: "multipart", fieldName: "photo", fields: { album: "a" } },
        mimeType: "image/png",
        signal: new AbortController().signal,
        onProgress: jest.fn<void, [ByteProgress]>(),
      }),
    ).resolves.toEqual(reply);

    expect(native.backgroundUpload).toHaveBeenCalledWith(
      operation,
      { entry: expect.objectContaining({ uri: "file:///root/photo.png" }) },
      "https://example.com/photos",
      {
        id: "photo-1",
        allowMetered: false,
        method: "PUT",
        headers: { Authorization: "Bearer t" },
        mimeType: "image/png",
        multipart: { fieldName: "photo", fields: { album: "a" } },
      },
      expect.any(Function),
    );
  });

  it("sends android.notification as the native notification fields", async () => {
    const { native, network } = fakeNetwork();
    native.backgroundUpload.mockResolvedValue(reply);
    const file = File.fromNative(fakeFile("file:///root/photo.png"));

    await network.backgroundUpload(file, "https://example.com/photos", {
      id: "photo",
      android: { notification: { title: "Uploading photo", description: "Holiday album" } },
    });

    expect(native.backgroundUpload.mock.lastCall?.[3]).toEqual({
      id: "photo",
      androidNotificationTitle: "Uploading photo",
      androidNotificationDescription: "Holiday album",
    });
  });

  it.each<[string, BackgroundTransferNotificationOptions]>([
    ["an empty description", { description: "" }],
    ["a blank title", { title: " " }],
    ["a description with a NUL character", { description: "\0" }],
  ])(
    "rejects an upload with %s as invalidArgument before any native work",
    async (_case, notification) => {
      const { native, network } = fakeNetwork();
      const file = File.fromNative(fakeFile("file:///root/a.bin"));

      const error = await rejection(
        network.backgroundUpload(file, "https://example.com/u", {
          id: "u",
          android: { notification },
        }),
      );

      expect(error.code).toBe("invalidArgument");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native.backgroundUpload).not.toHaveBeenCalled();
    },
  );

  it("leaves a binary body without multipart", async () => {
    const { native, network } = fakeNetwork();
    native.backgroundUpload.mockResolvedValue(reply);
    const file = File.fromNative(fakeFile("file:///root/a.bin"));
    await network.backgroundUpload(file, "https://example.com/u", {
      id: "a",
      body: { type: "binary" },
    });
    expect(native.backgroundUpload.mock.lastCall?.[3].multipart).toBeUndefined();
    await network.backgroundUpload(file, "https://example.com/u", { id: "b" });
    expect(native.backgroundUpload.mock.lastCall?.[3]).toEqual({
      id: "b",
      allowMetered: undefined,
      method: undefined,
      headers: undefined,
      mimeType: undefined,
      multipart: undefined,
    });
  });

  it("starts nothing for an aborted signal", async () => {
    const { native, network } = fakeNetwork();

    const error = await rejection(
      network.backgroundUpload(File.fromNative(fakeFile("file:///root/a.bin")), "https://x.test/", {
        id: "a",
        signal: AbortSignal.abort(),
      }),
    );

    expect(error.code).toBe("cancelled");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.backgroundUpload).not.toHaveBeenCalled();
  });

  it("rejects invalidArgument for a Directory or a foreign object without a native call", async () => {
    const { native, network } = fakeNetwork();
    const entry: FileSystemEntry = Directory.fromNative(fakeDirectory("file:///root/"));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory as a File, to test runtime rejection
    const directory = entry as File;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no native file, so the wrapper must reject it
    const foreign = Object.create(File.prototype) as File;

    for (const file of [directory, foreign]) {
      const error = await rejection(network.backgroundUpload(file, "https://x.test/", { id: "a" }));
      expect(error.code).toBe("invalidArgument");
    }

    expect(native.backgroundUpload).not.toHaveBeenCalled();
  });

  it("cancels the native operation when the start is aborted, and native decides the result", async () => {
    const { native, operation, network } = fakeNetwork();
    const pending = deferred<typeof reply>();
    native.backgroundUpload.mockReturnValue(pending.promise);
    const controller = new AbortController();

    const upload = network.backgroundUpload(
      File.fromNative(fakeFile("file:///root/a.bin")),
      "https://x.test/",
      { id: "a", signal: controller.signal },
    );

    await Promise.resolve();
    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    // The reply had arrived: it resolves anyway.
    pending.resolve(reply);
    await expect(upload).resolves.toEqual(reply);
  });

  it("forwards progress until the upload settles and drops later updates", async () => {
    const { native, network } = fakeNetwork();
    let report: ((progress: ByteProgress) => void) | undefined;

    native.backgroundUpload.mockImplementation(
      async (_operation, _source, _url, _request, onProgress) => {
        report = onProgress;
        onProgress?.({ bytesDone: 0, totalBytes: 9 });
        onProgress?.({ bytesDone: 9, totalBytes: 9 });

        return reply;
      },
    );

    const updates: Array<ByteProgress> = [];

    await network.backgroundUpload(File.fromNative(fakeFile("file:///root/a")), "https://x.test/", {
      id: "a",
      onProgress: (progress) => updates.push(progress),
    });

    report?.({ bytesDone: 0, totalBytes: 9 });
    expect(updates).toEqual([
      { bytesDone: 0, totalBytes: 9 },
      { bytesDone: 9, totalBytes: 9 },
    ]);
  });

  it("lists the records native holds, and converts a listing failure", async () => {
    const { native, network } = fakeNetwork();

    const records = [
      { id: "a", url: "https://example.com/a", state: "active" as const },
      { id: "b", url: "https://example.com/b", state: "completed" as const },
    ];

    native.pendingBackgroundUploads.mockResolvedValue(records);
    await expect(network.pendingBackgroundUploads()).resolves.toEqual(records);
    native.pendingBackgroundUploads.mockRejectedValue(new Error("ioError: Cannot read records"));
    expect((await rejection(network.pendingBackgroundUploads())).code).toBe("ioError");
  });

  it("attaches by id, forwards progress and resolves with the reply", async () => {
    const { native, operation, network } = fakeNetwork();

    native.attachBackgroundUpload.mockImplementation(async (_operation, _id, onProgress) => {
      onProgress?.({ bytesDone: 7, totalBytes: 9 });

      return reply;
    });

    const updates: Array<ByteProgress> = [];

    await expect(
      network.attachBackgroundUpload("a", { onProgress: (progress) => updates.push(progress) }),
    ).resolves.toEqual(reply);

    expect(updates).toEqual([{ bytesDone: 7, totalBytes: 9 }]);
    expect(native.attachBackgroundUpload).toHaveBeenCalledWith(
      operation,
      "a",
      expect.any(Function),
    );
  });

  it("starts an attach for an aborted signal with a cancelled operation, and native decides", async () => {
    const { native, operation, network } = fakeNetwork();
    const cancelledBeforeAttach: Array<number> = [];

    native.attachBackgroundUpload.mockImplementation(async () => {
      cancelledBeforeAttach.push(operation.cancel.mock.calls.length);

      return reply;
    });

    // A stored completed outcome still resolves with the reply.
    await expect(
      network.attachBackgroundUpload("done", { signal: AbortSignal.abort() }),
    ).resolves.toEqual(reply);
    expect(cancelledBeforeAttach).toEqual([1]);
    // An active upload is cancelled by native, which rejects.
    native.attachBackgroundUpload.mockRejectedValue(new Error("cancelled: Transfer was cancelled"));

    const error = await rejection(
      network.attachBackgroundUpload("active", { signal: AbortSignal.abort() }),
    );

    expect(error.code).toBe("cancelled");
  });

  it("cancels the native operation when an attach is aborted, and removes its listener", async () => {
    const { native, operation, network } = fakeNetwork();
    const pending = deferred<typeof reply>();
    native.attachBackgroundUpload.mockReturnValue(pending.promise);
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    const attach = network.attachBackgroundUpload("a", { signal: controller.signal });
    await Promise.resolve();
    expect(operation.cancel).not.toHaveBeenCalled();
    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    pending.reject(new Error("cancelled: Transfer was cancelled"));
    expect((await rejection(attach)).code).toBe("cancelled");
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("rejects an attach with the stored code and notFound for an unknown id, as native reports them", async () => {
    const { native, network } = fakeNetwork();
    native.attachBackgroundUpload.mockRejectedValue(
      new Error("networkError: The connection failed"),
    );
    expect((await rejection(network.attachBackgroundUpload("failed"))).code).toBe("networkError");
    native.attachBackgroundUpload.mockRejectedValue(
      new Error("notFound: No background upload has this id"),
    );
    expect((await rejection(network.attachBackgroundUpload("nope"))).code).toBe("notFound");
  });
});
