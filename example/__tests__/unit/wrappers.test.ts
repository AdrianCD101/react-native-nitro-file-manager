import { expect } from "@jest/globals";

import { Directory } from "../../../src/Directory";
import { FileSystemError } from "../../../src/errors/FileSystemError";
import { File } from "../../../src/File";
import { FileHandle } from "../../../src/FileHandle";
import { FileSystemClient } from "../../../src/FileSystemClient";
import { GalleryClient } from "../../../src/GalleryClient";
import { setEntryResolver } from "../../../src/internal/entryResolver";
import { setRequestOperationFactory } from "../../../src/internal/requestOperation";
import { PickerClient } from "../../../src/PickerClient";
import { SharingClient } from "../../../src/SharingClient";
import type { Directory as DirectorySpec } from "../../../src/specs/Directory.nitro";
import type { DirectoryListing } from "../../../src/specs/DirectoryListing.nitro";
import type { File as FileSpec } from "../../../src/specs/File.nitro";
import type { FileHandle as FileHandleSpec } from "../../../src/specs/FileHandle.nitro";
import type { FileSystemEntry as FileSystemEntrySpec } from "../../../src/specs/FileSystemEntry.nitro";
import type { FileSystemFactory as FileSystemFactorySpec } from "../../../src/specs/FileSystemFactory.nitro";
import type { FileSystemWatcher as FileSystemWatcherSpec } from "../../../src/specs/FileSystemWatcher.nitro";
import type { Gallery as GallerySpec } from "../../../src/specs/Gallery.nitro";
import type { Picker as PickerSpec } from "../../../src/specs/Picker.nitro";
import type { PickerOperation } from "../../../src/specs/PickerOperation.nitro";
import type { PublishOperation } from "../../../src/specs/PublishOperation.nitro";
import type { RequestOperation } from "../../../src/specs/RequestOperation.nitro";
import type { Sharing as SharingSpec } from "../../../src/specs/Sharing.nitro";
import type { SharingOperation } from "../../../src/specs/SharingOperation.nitro";
import type { CaptureDateTags } from "../../../src/types/CaptureDateTags";
import type { CaptureLocation } from "../../../src/types/CaptureLocation";
import type { EntryInfo } from "../../../src/types/EntryInfo";
import type { MediaKind } from "../../../src/types/MediaKind";
import type { PickDirectoryOptions } from "../../../src/types/PickDirectoryOptions";
import type { PickMediaOptions } from "../../../src/types/PickMediaOptions";
import type { ShareResult } from "../../../src/types/ShareResult";
import type { WatchChange } from "../../../src/types/WatchChange";
import type { WatchEvent } from "../../../src/types/WatchEvent";
import { WatchSubscription } from "../../../src/WatchSubscription";

// Unconfigured stand-in methods fail with a native-formatted message, as the HybridObjects do.

type HybridMembers = Pick<
  FileSystemEntrySpec,
  "__type" | "name" | "toString" | "equals" | "dispose"
>;

function hybrid(name: string): jest.Mocked<HybridMembers> {
  return {
    __type: `HybridObject<${name}>`,
    name,
    toString: stub<HybridMembers["toString"]>(() => `[HybridObject ${name}]`),
    equals: stub<HybridMembers["equals"]>(() => false),
    dispose: stub<HybridMembers["dispose"]>(() => {}),
  };
}

setRequestOperationFactory(fakeRequestOperation);

const nativeFailure = (code: string) => new Error(`${code}: native detail`);

type NativeBacked =
  | FileHandle
  | FileSystemClient
  | GalleryClient
  | PickerClient
  | SharingClient
  | WatchSubscription;

function expectHiddenNativeSlot(value: NativeBacked, symbolCount = 1): void {
  expect(Object.keys(value)).toEqual([]);
  expect(Object.getOwnPropertySymbols(value)).toHaveLength(symbolCount);
  expect(JSON.stringify(value)).toBe("{}");
}

function assertFileSystemError(value: unknown): asserts value is FileSystemError {
  if (!(value instanceof FileSystemError)) {
    throw new Error(`Expected a FileSystemError, got ${String(value)}`);
  }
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

function observedSignal() {
  const controller = new AbortController();
  const add = jest.spyOn(controller.signal, "addEventListener");
  const remove = jest.spyOn(controller.signal, "removeEventListener");

  return {
    controller,
    expectDetached() {
      const listeners = add.mock.calls.filter(([type]) => type === "abort");
      expect(listeners).toHaveLength(1);
      const [, listener] = listeners[0];
      expect(
        remove.mock.calls.some(([type, removed]) => type === "abort" && removed === listener),
      ).toBe(true);
    },
  };
}

function stub<M extends (...args: Array<never>) => void>(
  implementation: (...args: Parameters<M>) => ReturnType<M>,
): jest.Mock<ReturnType<M>, Parameters<M>> {
  return jest.fn<ReturnType<M>, Parameters<M>>(implementation);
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
      size: undefined,
      modificationTime: 1,
    })),
    remove: stub<FileSystemEntrySpec["remove"]>(async () => {}),
    copy: stub<FileSystemEntrySpec["copy"]>(async () => {}),
    move: stub<FileSystemEntrySpec["move"]>(async () => {}),
    rename: stub<FileSystemEntrySpec["rename"]>(async () => {}),
    watch: stub<FileSystemEntrySpec["watch"]>(() => fakeWatcher()),
    touch: stub<FileSystemEntrySpec["touch"]>(() => {}),
  };
}

function fakeWatcher(): jest.Mocked<FileSystemWatcherSpec> & {
  changeListeners: Array<(change: WatchChange) => void>;
} {
  const changeListeners: Array<(change: WatchChange) => void> = [];

  return {
    ...hybrid("FileSystemWatcher"),
    isActive: true,
    changeListeners,
    stop: stub<FileSystemWatcherSpec["stop"]>(() => {}),
    addOnChangeListener: stub<FileSystemWatcherSpec["addOnChangeListener"]>((listener) => {
      changeListeners.push(listener);

      return {
        remove: () => {
          const index = changeListeners.indexOf(listener);

          if (index >= 0) {
            changeListeners.splice(index, 1);
          }
        },
      };
    }),
  };
}

function fakeHandle(): jest.Mocked<FileHandleSpec> {
  return {
    ...hybrid("FileHandle"),
    isOpen: true,
    mode: "read",
    getOffset: stub<FileHandleSpec["getOffset"]>(() => 0),
    seek: stub<FileHandleSpec["seek"]>(() => {}),
    getSize: stub<FileHandleSpec["getSize"]>(() => 4),
    readBytes: stub<FileHandleSpec["readBytes"]>(() => new ArrayBuffer(2)),
    writeBytes: stub<FileHandleSpec["writeBytes"]>(() => {}),
    truncate: stub<FileHandleSpec["truncate"]>(() => {}),
    close: stub<FileHandleSpec["close"]>(() => {}),
  };
}

function fakeFile(uri: string): jest.Mocked<FileSpec> {
  return {
    ...fakeEntry(uri, false),
    size: 4,
    type: "text/plain",
    open: stub<FileSpec["open"]>(() => fakeHandle()),
    openSequential: stub<FileSpec["openSequential"]>(() => fakeHandle()),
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

function fakeSharingOperation(): jest.Mocked<SharingOperation> {
  return {
    ...hybrid("SharingOperation"),
    cancel: stub<SharingOperation["cancel"]>(() => {}),
  };
}

function fakeSharing(): jest.Mocked<SharingSpec> {
  return {
    ...hybrid("Sharing"),
    createOperation: stub<SharingSpec["createOperation"]>(() => fakeSharingOperation()),
    share: stub<SharingSpec["share"]>(async () => ({ outcome: "dismissed", activity: undefined })),
    open: stub<SharingSpec["open"]>(async () => ({ outcome: "dismissed", activity: undefined })),
  };
}

function nativeGallery(): jest.Mocked<GallerySpec> {
  return {
    ...hybrid("Gallery"),
    supportsSave: true,
    save: stub<GallerySpec["save"]>(async () => {
      throw nativeFailure("ioError");
    }),
  };
}

describe("Gallery wrapper", () => {
  it("reports whether this device can save to the media library", () => {
    expect(GalleryClient.fromNative(nativeGallery()).supportsSave).toBe(true);
    expect(GalleryClient.fromNative({ ...nativeGallery(), supportsSave: false }).supportsSave).toBe(
      false,
    );
  });

  it("unwraps files and waits for the native save before returning the opaque identifier", async () => {
    const native = nativeGallery();
    const saved = deferred<string>();
    native.save.mockReturnValue(saved.promise);
    const source = fakeFile("file:///photo.png");
    const gallery = GalleryClient.fromNative(native);
    expectHiddenNativeSlot(gallery);
    const result = gallery.save(File.fromNative(source));
    expect(native.save).toHaveBeenCalledWith({ entry: source }, undefined);
    saved.resolve("opaque-asset-id/L0/001");
    await expect(result).resolves.toBe("opaque-asset-id/L0/001");
    expect(source.remove).not.toHaveBeenCalled();
  });

  it("rejects foreign objects and directories asynchronously without native calls", async () => {
    const native = nativeGallery();
    const gallery = GalleryClient.fromNative(native);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately forged; save must reject each input
    const inputs = JSON.parse('[{"uri":"file:///foreign.png"}]') as Array<File>;
    Object.assign(inputs, { 1: Directory.fromNative(fakeDirectory("file:///folder/")) });

    for (const input of inputs) {
      const result = gallery.save(input);
      expect(result).toBeInstanceOf(Promise);
      await expect(result).rejects.toMatchObject({ code: "invalidArgument" });
    }

    expect(native.save).not.toHaveBeenCalled();
  });

  it("forwards android.album as the native album and saves without one by default", async () => {
    const native = nativeGallery();
    native.save.mockResolvedValue("content://media/external_primary/images/media/7");
    const gallery = GalleryClient.fromNative(native);
    const source = fakeFile("file:///photo.png");
    const file = File.fromNative(source);

    await gallery.save(file, { android: { album: "Holiday 2026 \u{e9}t\u{e9}" } });
    expect(native.save).toHaveBeenLastCalledWith(
      { entry: source },
      { androidAlbum: "Holiday 2026 \u{e9}t\u{e9}" },
    );
    await gallery.save(file, { android: { album: "a".repeat(255) } });
    expect(native.save).toHaveBeenLastCalledWith(
      { entry: source },
      { androidAlbum: "a".repeat(255) },
    );
    await gallery.save(file, { android: {} });
    expect(native.save).toHaveBeenLastCalledWith({ entry: source }, undefined);
    await gallery.save(file);
    expect(native.save).toHaveBeenLastCalledWith({ entry: source }, undefined);
  });

  it.each<[string, string]>([
    ["an empty name", ""],
    ["a dot", "."],
    ["a dot-dot", ".."],
    ["a slash", "a/b"],
    ["a backslash", String.raw`a\b`],
    ["a control character", "a\u{1}b"],
    ["a NUL character", "a\0b"],
    ["a DEL character", "a\u{7f}b"],
    ["256 UTF-8 bytes", "\u{e9}".repeat(128)],
  ])(
    "rejects an android.album with %s as invalidPath before any native call",
    async (_case, album) => {
      const native = nativeGallery();
      const file = File.fromNative(fakeFile("file:///photo.png"));

      const result = GalleryClient.fromNative(native).save(file, { android: { album } });

      await expect(result).rejects.toMatchObject({ code: "invalidPath" });
      expect(native.save).not.toHaveBeenCalled();
    },
  );

  it("rejects an android.album that is not a string as invalidArgument", async () => {
    const native = nativeGallery();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately mistyped; the wrapper must reject it
    const album = JSON.parse("42") as string;

    const result = GalleryClient.fromNative(native).save(
      File.fromNative(fakeFile("file:///photo.png")),
      { android: { album } },
    );

    await expect(result).rejects.toMatchObject({ code: "invalidArgument" });
    expect(native.save).not.toHaveBeenCalled();
  });

  it("forwards ios.album as the native iOS album, beside android.album", async () => {
    const native = nativeGallery();
    native.save.mockResolvedValue("6D1F1E9C-7B1A-4C5E-9F11-3A2B4C5D6E7F/L0/001");
    const gallery = GalleryClient.fromNative(native);
    const source = fakeFile("file:///photo.png");
    const file = File.fromNative(source);

    // A Photos title is not a path: a slash is allowed.
    await gallery.save(file, { ios: { album: "Trips / 2026 \u{e9}t\u{e9}" } });
    expect(native.save).toHaveBeenLastCalledWith(
      { entry: source },
      { iosAlbum: "Trips / 2026 \u{e9}t\u{e9}" },
    );
    await gallery.save(file, { ios: { album: "Trips" }, android: { album: "Trips" } });
    expect(native.save).toHaveBeenLastCalledWith(
      { entry: source },
      { androidAlbum: "Trips", iosAlbum: "Trips" },
    );
    await gallery.save(file, { ios: {} });
    expect(native.save).toHaveBeenLastCalledWith({ entry: source }, undefined);
  });

  it.each<[string, string]>([
    ["an empty title", ""],
    ["a control character", "a\u{1}b"],
    ["a NUL character", "a\0b"],
    ["a DEL character", "a\u{7f}b"],
  ])(
    "rejects an ios.album with %s as invalidArgument before any native call",
    async (_case, album) => {
      const native = nativeGallery();
      const file = File.fromNative(fakeFile("file:///photo.png"));

      const result = GalleryClient.fromNative(native).save(file, { ios: { album } });

      await expect(result).rejects.toMatchObject({ code: "invalidArgument" });
      expect(native.save).not.toHaveBeenCalled();
    },
  );

  it("rejects an ios.album that is not a string as invalidArgument", async () => {
    const native = nativeGallery();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately mistyped; the wrapper must reject it
    const album = JSON.parse("42") as string;

    const result = GalleryClient.fromNative(native).save(
      File.fromNative(fakeFile("file:///photo.png")),
      { ios: { album } },
    );

    await expect(result).rejects.toMatchObject({ code: "invalidArgument" });
    expect(native.save).not.toHaveBeenCalled();
  });

  it("rejects a save called without its Gallery before any native call", async () => {
    const native = nativeGallery();
    const gallery = GalleryClient.fromNative(native);
    const file = File.fromNative(fakeFile("file:///photo.png"));
    const result = gallery.save.call(undefined, file);
    await expect(result).rejects.toBeInstanceOf(FileSystemError);
    await expect(result).rejects.toMatchObject({
      code: "unknown",
      message: "unknown: Expected the Gallery exported by react-native-nitro-file-manager",
    });
    expect(native.save).not.toHaveBeenCalled();
  });

  it("normalizes native failures and permits a subsequent save", async () => {
    const native = nativeGallery();
    native.save.mockRejectedValueOnce(nativeFailure("permissionDenied"));
    native.save.mockResolvedValueOnce("content://media/external_primary/images/media/42");
    const gallery = GalleryClient.fromNative(native);
    const file = File.fromNative(fakeFile("file:///photo.png"));
    const failure = gallery.save(file);
    await expect(failure).rejects.toBeInstanceOf(FileSystemError);
    await expect(failure).rejects.toMatchObject({ code: "permissionDenied" });
    await expect(gallery.save(file)).resolves.toBe(
      "content://media/external_primary/images/media/42",
    );
    native.save.mockImplementationOnce(() => {
      throw nativeFailure("notFound");
    });
    await expect(gallery.save(file)).rejects.toMatchObject({ code: "notFound" });
  });
});

describe("Sharing wrapper", () => {
  it("opens the original native file and preserves handoff and dismissal results", async () => {
    const native = fakeSharing();
    const source = fakeFile("file:///report.pdf");
    const sharing = SharingClient.fromNative(native);
    expectHiddenNativeSlot(sharing);
    const file = File.fromNative(source);
    const handedOff = { outcome: "handed-off" as const, activity: "com.example.Reader" };
    native.open.mockResolvedValueOnce(handedOff);
    expect(await sharing.openWith(file)).toBe(handedOff);
    expect(native.open).toHaveBeenLastCalledWith({ entry: source });
    expect(await sharing.openWith(file)).toEqual({ outcome: "dismissed", activity: undefined });
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.share).not.toHaveBeenCalled();
    expect(source.copy).not.toHaveBeenCalled();
    expect(source.remove).not.toHaveBeenCalled();
  });

  it("rejects foreign objects, directories and batches before native open", async () => {
    const native = fakeSharing();
    const sharing = SharingClient.fromNative(native);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately forged; open must reject each value
    const inputs = JSON.parse("[{}, null, []]") as Array<File>;
    Object.assign(inputs, { 3: Directory.fromNative(fakeDirectory("file:///dir/")) });

    for (const input of inputs) {
      expect(await codeOf(sharing.openWith(input))).toBe("invalidArgument");
    }

    expect(native.open).not.toHaveBeenCalled();
  });

  it.each([
    "noHandler",
    "notFound",
    "permissionDenied",
    "unsupportedScheme",
    "invalidArgument",
    "cancelled",
  ])("normalizes native open rejection %s", async (code) => {
    const native = fakeSharing();
    native.open.mockRejectedValueOnce(nativeFailure(code));
    expect(
      await codeOf(
        SharingClient.fromNative(native).openWith(File.fromNative(fakeFile("file:///report.pdf"))),
      ),
    ).toBe(code);
  });

  it("turns a synchronous native open failure into a normalized Promise rejection", async () => {
    const native = fakeSharing();
    native.open.mockImplementationOnce(() => {
      throw nativeFailure("noHandler");
    });

    const pending = SharingClient.fromNative(native).openWith(
      File.fromNative(fakeFile("file:///report.pdf")),
    );

    expect(pending).toBeInstanceOf(Promise);
    expect(await codeOf(pending)).toBe("noHandler");
  });

  it("unwraps single files and batches while preserving order and repeated entries", async () => {
    const native = fakeSharing();
    const sharing = SharingClient.fromNative(native);
    const a = fakeFile("file:///a.txt");
    const b = fakeFile("file:///b.txt");
    const file = File.fromNative(a);
    expect(await sharing.share(file)).toEqual({ outcome: "dismissed", activity: undefined });
    expect(native.share).toHaveBeenLastCalledWith(
      expect.anything(),
      { files: [{ entry: a }], text: undefined, subject: undefined },
      undefined,
    );
    await sharing.share([file, File.fromNative(b), file]);
    expect(native.share).toHaveBeenLastCalledWith(
      expect.anything(),
      { files: [{ entry: a }, { entry: b }, { entry: a }], text: undefined, subject: undefined },
      undefined,
    );
    expect(native.createOperation.mock.results[0].value).not.toBe(
      native.createOperation.mock.results[1].value,
    );
  });

  it.each([
    { text: "Résumé 日本\nSecond line", subject: "Report — September" },
    { text: "Body only", subject: undefined },
    { text: undefined, subject: "Subject only" },
    { text: "", subject: "" },
  ])("forwards attachment text and subject unchanged: %j", async (options) => {
    const native = fakeSharing();
    const source = fakeFile("file:///report.txt");
    const file = File.fromNative(source);

    await SharingClient.fromNative(native).share([file, file], options);

    expect(native.share).toHaveBeenCalledWith(
      expect.anything(),
      { files: [{ entry: source }, { entry: source }], ...options },
      undefined,
    );
  });

  it("rejects text with an empty attachment batch before creating native work", async () => {
    const native = fakeSharing();
    const result = SharingClient.fromNative(native).share([], { text: "Body", subject: "Subject" });

    expect(await codeOf(result)).toBe("invalidArgument");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.share).not.toHaveBeenCalled();
  });

  it("forwards a copy of the iOS excluded activity types in order, and an empty list as none", async () => {
    const native = fakeSharing();
    const sharing = SharingClient.fromNative(native);
    const file = File.fromNative(fakeFile("file:///report.txt"));
    const types = ["com.apple.UIKit.activity.Print", "com.apple.UIKit.activity.AirDrop"];

    await sharing.share(file, { text: "Body", ios: { excludedActivityTypes: types } });
    const request = native.share.mock.calls[0][1];
    expect(request.iosExcludedActivityTypes).toEqual(types);
    expect(request.iosExcludedActivityTypes).not.toBe(types);
    expect(request.text).toBe("Body");

    await sharing.share(file, { ios: { excludedActivityTypes: [] } });
    expect(native.share.mock.calls[1][1].iosExcludedActivityTypes).toBeUndefined();
    await sharing.share(file, { ios: {} });
    expect(native.share.mock.calls[2][1].iosExcludedActivityTypes).toBeUndefined();
  });

  it.each<[string, unknown]>([
    ["an empty string", [""]],
    ["a blank string", [" \t\n"]],
    ["a NUL character", ["com.apple.UIKit.activity.Print\0"]],
    ["a non-string entry", [42]],
    ["a hole", Array<string>(1)],
    ["a blank entry after a valid one", ["com.apple.UIKit.activity.Print", " "]],
    ["a string instead of an array", "com.apple.UIKit.activity.Print"],
  ])("rejects excluded activity types with %s before native work", async (_case, value) => {
    const native = fakeSharing();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- mistyped on purpose; each value must be rejected
    const excludedActivityTypes = value as Array<string>;

    const shared = SharingClient.fromNative(native).share(
      File.fromNative(fakeFile("file:///report.txt")),
      { ios: { excludedActivityTypes } },
    );

    expect(await codeOf(shared)).toBe("invalidArgument");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.share).not.toHaveBeenCalled();
  });

  it("returns the native result unchanged for handoffs and dismissals", async () => {
    const native = fakeSharing();
    const sharing = SharingClient.fromNative(native);
    const file = File.fromNative(fakeFile("file:///a.txt"));
    const handedOff = { outcome: "handed-off" as const, activity: "com.example.Target" };
    native.share.mockResolvedValueOnce(handedOff);
    expect(await sharing.share(file)).toBe(handedOff);
    native.share.mockResolvedValueOnce({ outcome: "dismissed", activity: undefined });
    const dismissed = await sharing.share(file);
    expect(dismissed.outcome).toBe("dismissed");
    expect(dismissed.activity).toBeUndefined();
  });

  it("rejects empty, sparse, foreign and wrong-kind inputs before creating native work", async () => {
    const native = fakeSharing();
    const sharing = SharingClient.fromNative(native);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory posing as a File; it must be rejected
    const wrongKind = JSON.parse("{}") as File;
    Object.assign(wrongKind, Directory.fromNative(fakeDirectory("file:///dir/")));
    const directory = Directory.fromNative(fakeDirectory("file:///dir/"));
    const inputs: Array<File> = [];
    inputs.push(File.fromNative(fakeFile("file:///a.txt")));
    Object.assign(inputs, { 1: directory });

    for (const input of [[], Array<File>(2), [wrongKind], inputs]) {
      expect(await codeOf(sharing.share(input))).toBe("invalidArgument");
    }

    expect(native.createOperation).not.toHaveBeenCalled();
  });

  it("rejects pre-abort without an operation or native metadata reads", async () => {
    const native = fakeSharing();
    const controller = new AbortController();
    controller.abort();
    const file = fakeFile("file:///missing.txt");

    const shared = SharingClient.fromNative(native).share(File.fromNative(file), {
      signal: controller.signal,
    });

    expect(await codeOf(shared)).toBe("cancelled");
    expect(native.createOperation).not.toHaveBeenCalled();
    expect(file.info).not.toHaveBeenCalled();
  });

  it("forwards preparation progress with unknown totals and detaches after settlement", async () => {
    const native = fakeSharing();
    const progress = jest.fn();
    native.share.mockImplementation(async (_operation, _files, notify) => {
      notify?.({ bytesDone: 42, totalBytes: undefined, filesDone: 1, totalFiles: 2 });

      return { outcome: "dismissed", activity: undefined };
    });
    const { controller, expectDetached } = observedSignal();
    await SharingClient.fromNative(native).share(File.fromNative(fakeFile("file:///a.txt")), {
      signal: controller.signal,
      onProgress: progress,
    });
    expect(progress).toHaveBeenCalledWith({
      bytesDone: 42,
      totalBytes: undefined,
      filesDone: 1,
      totalFiles: 2,
    });
    const notify = native.share.mock.calls[0][2];
    notify?.({ bytesDone: 99, totalBytes: undefined, filesDone: 2, totalFiles: 2 });
    expect(progress).toHaveBeenCalledTimes(1);
    expectDetached();
  });

  it("preserves the native presentation commit when abort precedes promise delivery", async () => {
    const native = fakeSharing();
    const operation = fakeSharingOperation();
    native.createOperation.mockReturnValueOnce(operation);
    const result = deferred<ShareResult>();
    native.share.mockReturnValue(result.promise);
    const { controller, expectDetached } = observedSignal();

    const shared = SharingClient.fromNative(native).share(
      File.fromNative(fakeFile("file:///a.txt")),
      {
        signal: controller.signal,
      },
    );

    controller.abort(); // Native stand-in has committed; cancel intentionally does nothing.
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    const handedOff: ShareResult = { outcome: "handed-off", activity: "com.example.Recipient" };
    result.resolve(handedOff);
    expect(await shared).toBe(handedOff);
    expectDetached();
  });

  it("rejects accepted native cancellation without waiting for preparation", async () => {
    const native = fakeSharing();
    const result = deferred<ShareResult>();
    native.share.mockImplementation((operation) => {
      operation.cancel = () => result.reject(nativeFailure("cancelled"));

      return result.promise;
    });
    const { controller, expectDetached } = observedSignal();

    const shared = SharingClient.fromNative(native).share(
      File.fromNative(fakeFile("file:///a.txt")),
      {
        signal: controller.signal,
      },
    );

    controller.abort();
    expect(await codeOf(shared)).toBe("cancelled");
    expectDetached();
    result.resolve({ outcome: "dismissed", activity: undefined });
  });

  it.each([
    [
      "synchronous throw",
      "ioError",
      () => {
        throw nativeFailure("ioError");
      },
    ],
    ["rejection", "permissionDenied", () => Promise.reject(nativeFailure("permissionDenied"))],
  ] as const)("normalizes a native %s and always detaches", async (_kind, code, failure) => {
    const native = fakeSharing();
    native.share.mockImplementation(failure);
    const { controller, expectDetached } = observedSignal();

    const shared = SharingClient.fromNative(native).share(
      File.fromNative(fakeFile("file:///a.txt")),
      {
        signal: controller.signal,
      },
    );

    expect(shared).toBeInstanceOf(Promise);
    expect(await codeOf(shared)).toBe(code);
    expectDetached();
  });
});

const unavailable = () => {
  throw nativeFailure("ioError");
};

function fakeListing(entries: Array<FileSystemEntrySpec>): DirectoryListing {
  return {
    ...hybrid("DirectoryListing"),
    kinds: entries.map((entry) => (entry.isDirectory ? 1 : 0)),
    release: unavailable,
    uri: (index) => entries[index].uri,
    basename: unavailable,
    exists: unavailable,
    isDirectory: unavailable,
    modificationTime: unavailable,
    parentUri: unavailable,
    create: unavailable,
    info: unavailable,
    remove: unavailable,
    rename: unavailable,
    watch: unavailable,
    touch: unavailable,
    size: unavailable,
    type: unavailable,
    open: unavailable,
    openSequential: unavailable,
    text: unavailable,
    base64: unavailable,
    bytes: unavailable,
    writeText: unavailable,
    writeBase64: unavailable,
    writeBytes: unavailable,
    hash: unavailable,
    readCaptureDateTags: unavailable,
    readCaptureLocation: unavailable,
    contentUri: unavailable,
    getSize: unavailable,
    list: unavailable,
    listInfo: unavailable,
    createFile: unavailable,
    createDirectory: unavailable,
    copyTo: unavailable,
    copyFrom: unavailable,
    copyBetween: unavailable,
    moveTo: unavailable,
    moveFrom: unavailable,
    moveBetween: unavailable,
  };
}

function fakeDirectory(uri: string): jest.Mocked<DirectorySpec> {
  return {
    ...fakeEntry(uri, true),
    getSize: stub<DirectorySpec["getSize"]>(async () => 0),
    list: stub<DirectorySpec["list"]>(async () => fakeListing([])),
    listInfo: stub<DirectorySpec["listInfo"]>(async () => []),
    createFile: stub<DirectorySpec["createFile"]>((name) => fakeFile(`${uri}${name}`)),
    createDirectory: stub<DirectorySpec["createDirectory"]>((name) =>
      fakeDirectory(`${uri}${name}/`),
    ),
  };
}

function fakeRequestOperation(): jest.Mocked<RequestOperation> {
  return {
    ...hybrid("RequestOperation"),
    cancel: stub<RequestOperation["cancel"]>(() => {}),
    finalBytesDone: undefined,
    finalTotalBytes: undefined,
  };
}

function fakeFactory(): jest.Mocked<FileSystemFactorySpec> {
  return {
    ...hybrid("FileSystemFactory"),
    createRequestOperation:
      stub<FileSystemFactorySpec["createRequestOperation"]>(fakeRequestOperation),
    createPublishOperation: stub<FileSystemFactorySpec["createPublishOperation"]>(() => ({
      ...hybrid("PublishOperation"),
      cancel: stub<PublishOperation["cancel"]>(() => {}),
    })),
    publish: stub<FileSystemFactorySpec["publish"]>(async () =>
      fakeFile("file:///documents/published.txt"),
    ),
    supportsPublish: true,
    cacheDirectory: "file:///cache/",
    noBackupDirectory: "file:///no-backup/",
    documentDirectory: "file:///documents/",
    bundleDirectory: "file:///bundle/",
    libraryDirectory: undefined,
    externalCacheDirectory: undefined,
    externalFilesDirectory: undefined,
    externalFilesDirectories: [],
    appleSharedContainers: {},
    downloadDirectory: undefined,
    dcimDirectory: undefined,
    picturesDirectory: undefined,
    moviesDirectory: undefined,
    musicDirectory: undefined,
    getTotalDiskSpace: stub<FileSystemFactorySpec["getTotalDiskSpace"]>(() => 10),
    getAvailableDiskSpace: stub<FileSystemFactorySpec["getAvailableDiskSpace"]>(() => 5),
    createFile: stub<FileSystemFactorySpec["createFile"]>((uri) => fakeFile(uri)),
    createDirectory: stub<FileSystemFactorySpec["createDirectory"]>((uri) => fakeDirectory(uri)),
    entry: stub<FileSystemFactorySpec["entry"]>((uri) => fakeEntry(uri, uri.endsWith("/"))),
    findEntry: stub<FileSystemFactorySpec["findEntry"]>(() => undefined),
  };
}

async function codeOf(promise: Promise<unknown>): Promise<FileSystemError["code"]> {
  return (await rejection(promise)).code;
}

async function rejection(promise: Promise<unknown>): Promise<FileSystemError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("expected a rejection");
}

describe("File", () => {
  it("passes identity and metadata through to the native object", () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    expect(file).toBeInstanceOf(File);
    expect(file.isDirectory).toBe(false);
    expect(file.uri).toBe("file:///root/a.txt");
    expect(file.basename).toBe("a.txt");
    expect(file.exists).toBe(true);
    expect(file.size).toBe(4);
    expect(file.type).toBe("text/plain");
    expect(file.modificationTime).toBe(1);
    expect("creationTime" in file).toBe(false);
    expect(file.parentUri).toBe("file:///root/");
    expect(file.info()).toEqual(native.info());
  });

  it("converts synchronous native throws into FileSystemError", () => {
    const native = fakeFile("file:///root/a.txt");
    native.create.mockImplementation(() => {
      throw nativeFailure("alreadyExists");
    });
    const file = File.fromNative(native);
    let caught: unknown;

    try {
      file.create({ overwrite: false });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(FileSystemError);
    expect(caught).toMatchObject({
      code: "alreadyExists",
      message: "alreadyExists: native detail",
    });
    expect(native.create).toHaveBeenCalledWith({ overwrite: false });
  });

  it("converts rejections and synchronous throws inside promise methods into rejections", async () => {
    const native = fakeFile("file:///root/a.txt");
    native.text.mockRejectedValue(nativeFailure("notFound"));
    native.writeText.mockImplementation(() => {
      throw nativeFailure("permissionDenied");
    });
    const file = File.fromNative(native);
    expect((await rejection(file.text())).code).toBe("notFound");
    const write = file.writeText("x", { append: true });
    expect(write).toBeInstanceOf(Promise);
    expect((await rejection(write)).code).toBe("permissionDenied");
    expect(native.writeText).toHaveBeenCalledWith("x", { append: true });
  });

  it("forwards every content method and its arguments", async () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    const bytes = new ArrayBuffer(1);
    expect(await file.text()).toBe("text");
    expect(await file.base64()).toBe("dGV4dA==");
    expect((await file.bytes()).byteLength).toBe(4);
    await file.writeBase64("AA==");
    await file.writeBytes(bytes, { append: true });
    expect(await file.hash("sha256")).toBe("abc");
    await file.remove({ idempotent: true });
    expect(native.writeBase64).toHaveBeenCalledWith("AA==", undefined);
    expect(native.writeBytes).toHaveBeenCalledWith(bytes, { append: true });
    expect(native.hash).toHaveBeenCalledWith("sha256", expect.anything(), undefined);
    expect(native.remove).toHaveBeenCalledWith({ idempotent: true });
  });

  it("unwraps the destination for copy and move and rejects foreign destinations", async () => {
    const native = fakeFile("file:///root/a.txt");
    const targetNative = fakeDirectory("file:///root/dir/");
    const file = File.fromNative(native);
    const target = Directory.fromNative(targetNative);
    await file.copy(target, { overwrite: true });
    await file.move(target);
    // No onProgress means no native callback, so native skips the folder walk.
    expect(native.copy).toHaveBeenCalledWith(
      targetNative,
      expect.objectContaining({ name: "RequestOperation" }),
      { overwrite: true },
      undefined,
    );
    expect(native.move).toHaveBeenCalledWith(
      targetNative,
      expect.objectContaining({ name: "RequestOperation" }),
      undefined,
      undefined,
    );
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- unregistered; copy must reject it before native
    const foreign = Object.create(Directory.prototype) as Directory;
    expect((await rejection(file.copy(foreign))).code).toBe("invalidArgument");
    expect(native.copy).toHaveBeenCalledTimes(1);
  });

  it("rejects a rename containing NUL before calling native code", async () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    const error = await rejection(file.rename("a\u0000b"));
    expect(error.code).toBe("invalidPath");
    expect(native.rename).not.toHaveBeenCalled();
    await file.rename("b.txt");
    expect(native.rename).toHaveBeenCalledWith("b.txt");
  });

  it("wraps the handle returned by open", () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    const handle = file.open("readwrite");
    expect(handle).toBeInstanceOf(FileHandle);
    expect(native.open).toHaveBeenCalledWith("readwrite");
    native.open.mockImplementation(() => {
      throw nativeFailure("notFound");
    });
    expect(() => file.open()).toThrow(FileSystemError);
  });
});

async function captureDateOf(tags: CaptureDateTags) {
  const native = fakeFile("file:///root/photo.jpg");
  native.readCaptureDateTags.mockResolvedValue(tags);

  return File.fromNative(native).captureDate();
}

describe("File.captureDate", () => {
  it("reads the wall-clock time with its offset and the instant they name", async () => {
    const date = await captureDateOf({
      dateTimeOriginal: "2026:10:18 12:05:00",
      offsetTimeOriginal: "+08:00",
    });

    expect(date).toEqual({
      local: "2026-10-18T12:05:00",
      offset: "+08:00",
      epochMs: 1_792_296_300_000,
    });
  });

  it("reads a negative offset", async () => {
    const date = await captureDateOf({
      dateTimeOriginal: "2025:03:09 23:59:58",
      offsetTimeOriginal: "-05:00",
    });

    expect(date).toEqual({
      local: "2025-03-09T23:59:58",
      offset: "-05:00",
      epochMs: 1_741_582_798_000,
    });
  });

  it("names no instant when the file records no offset", async () => {
    const date = await captureDateOf({ dateTimeOriginal: "2026:10:18 12:05:00" });

    expect(date).toEqual({ local: "2026-10-18T12:05:00", offset: undefined, epochMs: undefined });
  });

  it.each([
    ["zeroed", "0000:00:00 00:00:00"],
    ["blank", "    :  :     :  :  "],
    ["impossible", "2026:02:30 10:00:00"],
    ["past-midnight", "2026:10:18 24:00:00"],
    ["ISO-formatted", "2026-10-18T12:05:00"],
  ])("resolves undefined for a %s date", async (_kind, dateTimeOriginal) => {
    expect(await captureDateOf({ dateTimeOriginal, offsetTimeOriginal: "+08:00" })).toBeUndefined();
  });

  it("resolves undefined when the file records no date, even with an offset", async () => {
    expect(await captureDateOf({ offsetTimeOriginal: "+08:00" })).toBeUndefined();
    expect(await captureDateOf({})).toBeUndefined();
  });

  it.each(["+8:00", "08:00", "+08:60", "+15:00", "   :  "])(
    "drops the malformed offset %j and keeps the wall-clock time",
    async (offsetTimeOriginal) => {
      const date = await captureDateOf({
        dateTimeOriginal: "2026:10:18 12:05:00",
        offsetTimeOriginal,
      });

      expect(date).toEqual({ local: "2026-10-18T12:05:00", offset: undefined, epochMs: undefined });
    },
  );

  it("rejects with the native error code", async () => {
    const native = fakeFile("file:///root/missing.jpg");
    native.readCaptureDateTags.mockRejectedValue(nativeFailure("notFound"));

    expect((await rejection(File.fromNative(native).captureDate())).code).toBe("notFound");
  });

  it("reads a listed child through its listing, by index", async () => {
    const readCaptureDateTags = stub<DirectoryListing["readCaptureDateTags"]>(async () => ({
      dateTimeOriginal: "2026:10:18 12:05:00",
    }));
    const listing = {
      ...fakeListing([fakeFile("file:///root/a.jpg"), fakeFile("file:///root/b.jpg")]),
      readCaptureDateTags,
    };
    const root = fakeDirectory("file:///root/");
    root.list.mockResolvedValue(listing);
    const [, second] = await Directory.fromNative(root).list();

    if (!(second instanceof File)) {
      throw new Error("Expected a File");
    }

    expect(await second.captureDate()).toEqual({
      local: "2026-10-18T12:05:00",
      offset: undefined,
      epochMs: undefined,
    });
    expect(readCaptureDateTags).toHaveBeenCalledWith(1);
  });
});

async function captureLocationOf(location: CaptureLocation | undefined) {
  const native = fakeFile("file:///root/photo.jpg");
  native.readCaptureLocation.mockResolvedValue(location);

  return File.fromNative(native).captureLocation();
}

describe("File.captureLocation", () => {
  it("reads the coordinates the file records", async () => {
    expect(await captureLocationOf({ latitude: 1.557, longitude: 110.344 })).toEqual({
      latitude: 1.557,
      longitude: 110.344,
    });
  });

  it.each([
    ["the south-western extreme", { latitude: -90, longitude: -180 }],
    ["the north-eastern extreme", { latitude: 90, longitude: 180 }],
    ["a place on the equator", { latitude: 0, longitude: 110.344 }],
    ["a place on the prime meridian", { latitude: 51.4779, longitude: 0 }],
  ])("keeps %s", async (_place, location) => {
    expect(await captureLocationOf(location)).toEqual(location);
  });

  it.each([
    ["no coordinates", undefined],
    ["the zeros a camera writes without a fix", { latitude: 0, longitude: 0 }],
    ["negative zeros", { latitude: -0, longitude: -0 }],
    ["a latitude past the pole", { latitude: 90.001, longitude: 110.344 }],
    ["a longitude past the antimeridian", { latitude: 1.557, longitude: -180.001 }],
    ["a latitude that is not a number", { latitude: Number.NaN, longitude: 110.344 }],
    ["an infinite longitude", { latitude: 1.557, longitude: Number.POSITIVE_INFINITY }],
  ])("resolves undefined for %s", async (_kind, location) => {
    expect(await captureLocationOf(location)).toBeUndefined();
  });

  it("rejects with the native error code", async () => {
    const native = fakeFile("file:///root/missing.jpg");
    native.readCaptureLocation.mockRejectedValue(nativeFailure("notFound"));

    expect((await rejection(File.fromNative(native).captureLocation())).code).toBe("notFound");
  });

  it("reads a listed child through its listing, by index", async () => {
    const readCaptureLocation = stub<DirectoryListing["readCaptureLocation"]>(async () => ({
      latitude: -33.4489,
      longitude: -70.6693,
    }));
    const listing = {
      ...fakeListing([fakeFile("file:///root/a.jpg"), fakeFile("file:///root/b.jpg")]),
      readCaptureLocation,
    };
    const root = fakeDirectory("file:///root/");
    root.list.mockResolvedValue(listing);
    const [, second] = await Directory.fromNative(root).list();

    if (!(second instanceof File)) {
      throw new Error("Expected a File");
    }

    expect(await second.captureLocation()).toEqual({ latitude: -33.4489, longitude: -70.6693 });
    expect(readCaptureLocation).toHaveBeenCalledWith(1);
  });
});

describe("housekeeping", () => {
  it("passes touch through and converts failures", () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    file.touch(1234);
    expect(native.touch).toHaveBeenCalledWith(1234);
    file.touch();
    expect(native.touch).toHaveBeenLastCalledWith(undefined);

    native.touch.mockImplementation(() => {
      throw nativeFailure("notFound");
    });
    let caught: unknown;

    try {
      Directory.fromNative(fakeDirectory("file:///root/d/")).touch();
      file.touch();
    } catch (error) {
      caught = error;
    }

    assertFileSystemError(caught);
    expect(caught.code).toBe("notFound");
  });

  it("exposes contentUri on files", () => {
    const native = fakeFile("file:///root/a.txt");
    const file = File.fromNative(native);
    expect(file.contentUri()).toBe("content://provider/a.txt");
    native.contentUri.mockImplementation(() => {
      throw nativeFailure("unsupportedScheme");
    });
    let caught: unknown;

    try {
      file.contentUri();
    } catch (error) {
      caught = error;
    }

    assertFileSystemError(caught);
    expect(caught.code).toBe("unsupportedScheme");
  });
});

describe("Directory", () => {
  it("returns listing snapshots directly through one native call", async () => {
    const native = fakeDirectory("file:///root/");

    const rows: Array<EntryInfo> = [
      {
        uri: "file:///root/a.txt",
        basename: "a.txt",
        exists: true,
        isDirectory: false,
        size: 0,
        type: "text/plain",
      },
      { uri: "file:///root/sub/", basename: "sub", exists: true, isDirectory: true },
    ];

    native.listInfo.mockResolvedValue(rows);
    expect(await Directory.fromNative(native).listInfo()).toBe(rows);
    expect(native.listInfo).toHaveBeenCalledTimes(1);
    expect(native.list).not.toHaveBeenCalled();
    expect(native.info).not.toHaveBeenCalled();
  });

  it("converts synchronous throws and rejected promises from listInfo", async () => {
    const native = fakeDirectory("file:///root/");
    const directory = Directory.fromNative(native);
    native.listInfo.mockImplementationOnce(() => {
      throw nativeFailure("notADirectory");
    });
    expect(await codeOf(directory.listInfo())).toBe("notADirectory");
    native.listInfo.mockRejectedValueOnce(nativeFailure("permissionDenied"));
    expect(await codeOf(directory.listInfo())).toBe("permissionDenied");
  });

  it("returns native size totals and converts failures", async () => {
    const native = fakeDirectory("file:///root/");
    const directory = Directory.fromNative(native);
    native.getSize.mockResolvedValue(123);
    await expect(directory.getSize()).resolves.toBe(123);
    native.getSize.mockRejectedValue(nativeFailure("permissionDenied"));
    await expect(directory.getSize()).rejects.toMatchObject({ code: "permissionDenied" });
  });

  it("wraps listed children as File and Directory by kind", async () => {
    const native = fakeDirectory("file:///root/");
    native.list.mockResolvedValue(
      fakeListing([fakeEntry("file:///root/a.txt", false), fakeEntry("file:///root/sub/", true)]),
    );
    const listed = await Directory.fromNative(native).list();
    expect(listed).toHaveLength(2);
    expect(listed[0]).toBeInstanceOf(File);
    expect(listed[0]?.isDirectory).toBe(false);
    expect(listed[1]).toBeInstanceOf(Directory);
    expect(listed[1]?.isDirectory).toBe(true);
    expect(listed[1]?.uri).toBe("file:///root/sub/");
  });

  it("wraps created children and rejects NUL in names before calling native code", () => {
    const native = fakeDirectory("file:///root/");
    const directory = Directory.fromNative(native);
    expect(directory.isDirectory).toBe(true);
    expect(directory.createFile("a.txt", "text/plain")).toBeInstanceOf(File);
    expect(directory.createDirectory("sub")).toBeInstanceOf(Directory);
    expect(native.createFile).toHaveBeenCalledWith("a.txt", "text/plain");
    expect(() => directory.createFile("a\u0000b")).toThrow(FileSystemError);
    expect(() => directory.createDirectory("a\u0000b")).toThrow(/\binvalidPath:/);
    expect(native.createFile).toHaveBeenCalledTimes(1);
    expect(native.createDirectory).toHaveBeenCalledTimes(1);
  });

  it("converts native failures from list and child creation", async () => {
    const native = fakeDirectory("file:///root/");
    native.list.mockRejectedValue(nativeFailure("notADirectory"));
    native.createFile.mockImplementation(() => {
      throw nativeFailure("notFound");
    });
    const directory = Directory.fromNative(native);
    expect((await rejection(directory.list())).code).toBe("notADirectory");
    expect(() => directory.createFile("a")).toThrow(/^notFound: native detail$/);
  });
});

describe("FileHandle", () => {
  it("forwards byte operations and converts failures", () => {
    const native = fakeHandle();
    const handle = FileHandle.fromNative(native);
    expectHiddenNativeSlot(handle);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a copy lacks the native slot, so isOpen throws
    const copy = Object.assign(Object.create(FileHandle.prototype), handle) as FileHandle;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the slot isn't inherited, so isOpen throws
    const inherited = Object.create(handle) as FileHandle;
    expect(() => copy.isOpen).toThrow(TypeError);
    expect(() => inherited.isOpen).toThrow(TypeError);
    expect(handle.isOpen).toBe(true);
    expect(handle.mode).toBe("read");
    expect(handle.getOffset()).toBe(0);
    expect(handle.getSize()).toBe(4);
    handle.seek(2);
    expect(handle.readBytes(2).byteLength).toBe(2);
    const bytes = new ArrayBuffer(1);
    handle.writeBytes(bytes);
    handle.close();
    expect(native.seek).toHaveBeenCalledWith(2);
    expect(native.readBytes).toHaveBeenCalledWith(2);
    expect(native.writeBytes).toHaveBeenCalledWith(bytes);
    expect(native.close).toHaveBeenCalledTimes(1);
    native.getOffset.mockImplementation(() => {
      throw nativeFailure("handleClosed");
    });
    expect(() => handle.getOffset()).toThrow(FileSystemError);
    expect(() => handle.getOffset()).toThrow(/^handleClosed: /);
  });

  it("forwards truncate and converts its failures", () => {
    const native = fakeHandle();
    const handle = FileHandle.fromNative(native);
    handle.truncate(3);
    expect(native.truncate).toHaveBeenCalledWith(3);
    native.truncate.mockImplementation(() => {
      throw nativeFailure("permissionDenied");
    });
    expect(() => handle.truncate(1)).toThrow(FileSystemError);
    expect(() => handle.truncate(1)).toThrow(/^permissionDenied: /);
  });
});

function onlyBuffer(calls: ReadonlyArray<readonly [ArrayBuffer, ...Array<unknown>]>): ArrayBuffer {
  expect(calls).toHaveLength(1);
  const [call] = calls;

  if (call === undefined) {
    throw new Error("expected one native write");
  }

  return call[0];
}

describe("writeBytes byte input", () => {
  type NativeBufferFor = (bytes: ArrayBuffer | ArrayBufferView) => Promise<ArrayBuffer>;

  const writers: Array<[string, NativeBufferFor]> = [
    [
      "File.writeBytes",
      async (bytes) => {
        const native = fakeFile("file:///root/a.bin");
        await File.fromNative(native).writeBytes(bytes);

        return onlyBuffer(native.writeBytes.mock.calls);
      },
    ],
    [
      "FileHandle.writeBytes",
      async (bytes) => {
        const native = fakeHandle();
        FileHandle.fromNative(native).writeBytes(bytes);

        return onlyBuffer(native.writeBytes.mock.calls);
      },
    ],
  ];

  it.each(writers)(
    "%s passes the buffer of a whole-buffer view without a copy",
    async (_name, nativeBufferFor) => {
      const view = new Uint8Array([1, 2, 3]);
      expect(await nativeBufferFor(view)).toBe(view.buffer);
    },
  );

  it.each(writers)(
    "%s writes a new buffer holding only the bytes of a sub-view",
    async (_name, nativeBufferFor) => {
      const wide = new Uint8Array([9, 1, 2, 3, 9]);
      const received = await nativeBufferFor(wide.subarray(1, 4));
      expect(received).not.toBe(wide.buffer);
      expect(Array.from(new Uint8Array(received))).toEqual([1, 2, 3]);
    },
  );

  it.each(writers)(
    "%s writes a new buffer holding only the bytes of a DataView",
    async (_name, nativeBufferFor) => {
      const wide = new Uint8Array([9, 4, 5, 9]);
      const received = await nativeBufferFor(new DataView(wide.buffer, 1, 2));
      expect(received).not.toBe(wide.buffer);
      expect(Array.from(new Uint8Array(received))).toEqual([4, 5]);
    },
  );

  it.each(writers)(
    "%s copies a view over a SharedArrayBuffer into an ArrayBuffer",
    async (_name, nativeBufferFor) => {
      const shared = new Uint8Array(new SharedArrayBuffer(3));
      shared.set([7, 8, 9]);
      const received = await nativeBufferFor(shared);
      expect(received).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(received))).toEqual([7, 8, 9]);
    },
  );

  it("rejects File.writeBytes with invalidArgument for a value that is not bytes, before any native call", async () => {
    const native = fakeFile("file:///root/a.bin");
    const file = File.fromNative(native);
    // @ts-expect-error A number array is not binary input.
    const write = file.writeBytes([1, 2, 3]);
    expect((await rejection(write)).code).toBe("invalidArgument");
    expect(native.writeBytes).not.toHaveBeenCalled();
  });

  it("throws FileHandle.writeBytes with invalidArgument for a value that is not bytes, before any native call", () => {
    const native = fakeHandle();
    const handle = FileHandle.fromNative(native);
    // @ts-expect-error A string is not binary input.
    const write = () => handle.writeBytes("bytes");
    expect(write).toThrow(FileSystemError);
    expect(write).toThrow(/^invalidArgument: /);
    expect(native.writeBytes).not.toHaveBeenCalled();
  });
});

describe("FileSystemClient", () => {
  it("reports whether this device can publish", () => {
    expect(FileSystemClient.fromNative(fakeFactory()).supportsPublish).toBe(true);
    expect(
      FileSystemClient.fromNative({ ...fakeFactory(), supportsPublish: false }).supportsPublish,
    ).toBe(false);
  });

  it("finds typed entries and passes through undefined for missing entries", () => {
    const native = fakeFactory();
    const factory = FileSystemClient.fromNative(native);
    native.findEntry.mockReturnValueOnce(fakeFile("file:///file"));
    native.findEntry.mockReturnValueOnce(fakeDirectory("file:///directory.txt/"));

    expect(factory.findEntry("file:///file")).toBeInstanceOf(File);
    expect(factory.findEntry("file:///directory.txt")).toBeInstanceOf(Directory);
    expect(factory.findEntry("file:///missing")).toBeUndefined();
    expect(native.findEntry.mock.calls).toEqual([
      ["file:///file"],
      ["file:///directory.txt"],
      ["file:///missing"],
    ]);
    expect(native.entry).not.toHaveBeenCalled();
  });

  it("rejects NUL before finding entries and preserves native failures", () => {
    const native = fakeFactory();
    const factory = FileSystemClient.fromNative(native);
    expect(() => factory.findEntry("file:///bad\u0000uri")).toThrow(/^invalidPath: /);
    expect(native.findEntry).not.toHaveBeenCalled();

    for (const code of [
      "permissionDenied",
      "invalidPath",
      "unsupportedScheme",
      "ioError",
    ] as const) {
      native.findEntry.mockImplementation(() => {
        throw nativeFailure(code);
      });
      expect(() => factory.findEntry("file:///entry")).toThrow(FileSystemError);
      expect(() => factory.findEntry("file:///entry")).toThrow(`${code}: native detail`);
    }
  });

  it("passes through available and unavailable external files locations", () => {
    const native = fakeFactory();
    const factory = FileSystemClient.fromNative(native);
    expectHiddenNativeSlot(factory);
    expect(factory.externalFilesDirectory).toBeUndefined();
    expect(factory.externalFilesDirectories).toEqual([]);
    Object.assign(native, { externalFilesDirectory: "file:///external/files/" });
    expect(factory.externalFilesDirectory).toBe("file:///external/files/");
    const volumes = ["file:///external/files/", "file:///secondary/files/"];
    Object.assign(native, { externalFilesDirectories: volumes });
    expect(factory.externalFilesDirectories).toEqual(volumes);
  });

  it("passes locations and disk space through", () => {
    const native = fakeFactory();
    const factory = FileSystemClient.fromNative(native);
    expect(factory.cacheDirectory).toBe("file:///cache/");
    expect(factory.noBackupDirectory).toBe("file:///no-backup/");
    expect(factory.documentDirectory).toBe("file:///documents/");
    expect(factory.bundleDirectory).toBe("file:///bundle/");
    expect(factory.libraryDirectory).toBeUndefined();
    expect(factory.appleSharedContainers).toEqual({});
    expect(factory.getTotalDiskSpace()).toBe(10);
    expect(factory.getAvailableDiskSpace()).toBe(5);
    native.getAvailableDiskSpace.mockImplementation(() => {
      throw nativeFailure("ioError");
    });
    expect(() => factory.getAvailableDiskSpace()).toThrow(FileSystemError);
  });

  it("creates wrappers, resolves entries by kind, and rejects NUL in URIs", () => {
    const native = fakeFactory();
    const factory = FileSystemClient.fromNative(native);
    expect(factory.file("file:///a.txt")).toBeInstanceOf(File);
    expect(factory.directory("file:///a")).toBeInstanceOf(Directory);
    expect(factory.entry("file:///a.txt")).toBeInstanceOf(File);
    expect(factory.entry("file:///a/")).toBeInstanceOf(Directory);

    for (const call of [
      () => factory.file("file:///a\u0000"),
      () => factory.directory("file:///a\u0000/"),
      () => factory.entry("file:///a\u0000"),
    ]) {
      expect(call).toThrow(/^invalidPath: /);
    }

    expect(native.createFile).toHaveBeenCalledTimes(1);
    expect(native.createDirectory).toHaveBeenCalledTimes(1);
    expect(native.entry).toHaveBeenCalledTimes(2);
    native.createFile.mockImplementation(() => {
      throw nativeFailure("unsupportedScheme");
    });
    expect(() => factory.file("https://x")).toThrow(/^unsupportedScheme: /);
  });
});

describe("watch", () => {
  beforeEach(() => {
    setEntryResolver((uri, isDirectory) =>
      isDirectory ? Directory.fromNative(fakeDirectory(uri)) : File.fromNative(fakeFile(uri)),
    );
  });

  it("passes options to native and resolves change URIs into File and Directory targets", () => {
    const native = fakeDirectory("file:///root/watched/");
    const watcher = fakeWatcher();
    native.watch.mockReturnValue(watcher);
    const events: Array<WatchEvent> = [];

    const subscription = Directory.fromNative(native).watch((event) => events.push(event), {
      debounceMs: 0,
      events: ["created"],
    });

    expectHiddenNativeSlot(subscription, 2);
    expect(native.watch).toHaveBeenCalledWith({ debounceMs: 0, events: ["created"] });
    expect(subscription).toBeInstanceOf(WatchSubscription);
    expect(subscription.isActive).toBe(true);

    const [listener] = watcher.changeListeners;
    listener({ type: "created", uri: "file:///root/watched/a.txt", isDirectory: false });
    listener({ type: "created", uri: "file:///root/watched/sub/", isDirectory: true });
    listener({
      type: "renamed",
      uri: "file:///root/watched/a.txt",
      isDirectory: false,
      newUri: "file:///root/watched/b.txt",
      newIsDirectory: false,
    });
    expect(events).toHaveLength(3);
    expect(events[0].target).toBeInstanceOf(File);
    expect(events[0].target.uri).toBe("file:///root/watched/a.txt");
    expect(events[0].newTarget).toBeUndefined();
    expect(events[1].target).toBeInstanceOf(Directory);
    expect(events[2].newTarget).toBeInstanceOf(File);
    expect(events[2].newTarget?.uri).toBe("file:///root/watched/b.txt");
  });

  it("forwards options, removes the native listener on remove(), and stops the watcher", () => {
    const native = fakeFile("file:///root/a.txt");
    const watcher = fakeWatcher();
    native.watch.mockReturnValue(watcher);
    const file = File.fromNative(native);
    const subscription = file.watch(() => {}, { debounceMs: 250 });
    expect(native.watch).toHaveBeenCalledWith({ debounceMs: 250 });
    expect(watcher.changeListeners).toHaveLength(1);
    subscription.remove();
    subscription.remove();
    expect(watcher.changeListeners).toHaveLength(0);
    expect(watcher.stop).toHaveBeenCalledTimes(2);
  });

  it("converts a native throw from watch into FileSystemError", () => {
    const native = fakeFile("file:///root/missing.txt");
    native.watch.mockImplementation(() => {
      throw nativeFailure("notFound");
    });
    let caught: unknown;

    try {
      File.fromNative(native).watch(() => {});
    } catch (error) {
      caught = error;
    }

    assertFileSystemError(caught);
    expect(caught.code).toBe("notFound");
  });
});

type PickerMethod =
  | "pickFile"
  | "pickFiles"
  | "pickDirectory"
  | "exportFile"
  | "pickMediaFile"
  | "pickMediaFiles";

/** The option fields every chooser method shares. */
type PickerCallOptions = PickDirectoryOptions;

function fakeOperation(): jest.Mocked<PickerOperation> {
  return {
    ...hybrid("PickerOperation"),
    cancel: stub<PickerOperation["cancel"]>(() => {}),
  };
}

describe("PickerClient", () => {
  const token = "nfm-picker:2:ios:a12bc345-6789-4abc-8def-0123456789ab";

  function fakePicker(): jest.Mocked<PickerSpec> {
    return {
      ...hybrid("Picker"),
      createOperation: stub<PickerSpec["createOperation"]>(() => fakeOperation()),
      pickFile: stub<PickerSpec["pickFile"]>(async () => undefined),
      pickFiles: stub<PickerSpec["pickFiles"]>(async () => []),
      pickDirectory: stub<PickerSpec["pickDirectory"]>(async () => undefined),
      exportFile: stub<PickerSpec["exportFile"]>(async () => undefined),
      pickMediaFile: stub<PickerSpec["pickMediaFile"]>(async () => undefined),
      pickMediaFiles: stub<PickerSpec["pickMediaFiles"]>(async () => []),
      persist: stub<PickerSpec["persist"]>(async () => token),
      listRegistrations: stub<PickerSpec["listRegistrations"]>(async () => []),
      restore: stub<PickerSpec["restore"]>(async () => fakeFile("file:///restored/a.txt")),
      forget: stub<PickerSpec["forget"]>(async () => {}),
    };
  }

  /** Separate commit and delivery let an abort land after native success, before JS sees it. */
  function pendingPicker() {
    const native = fakePicker();
    const operation = fakeOperation();
    const completion = deferred<void>();
    let terminal = false;

    function fail(error: Error) {
      if (terminal) {
        return;
      }

      terminal = true;
      completion.reject(error);
    }

    operation.cancel.mockImplementation(() => fail(nativeFailure("cancelled")));
    native.createOperation.mockReturnValue(operation);
    native.pickFile.mockImplementation(() =>
      completion.promise.then(() => fakeFile("file:///picked/a.txt")),
    );
    native.pickFiles.mockImplementation(() =>
      completion.promise.then(() => [fakeFile("file:///picked/a.txt")]),
    );
    native.pickDirectory.mockImplementation(() =>
      completion.promise.then(() => fakeDirectory("file:///picked/dir/")),
    );
    native.exportFile.mockImplementation(() =>
      completion.promise.then(() => fakeFile("file:///exported/a.txt")),
    );
    native.pickMediaFile.mockImplementation(() =>
      completion.promise.then(() => fakeFile("file:///picked/IMG_0001.HEIC")),
    );
    native.pickMediaFiles.mockImplementation(() =>
      completion.promise.then(() => [fakeFile("file:///picked/IMG_0001.HEIC")]),
    );

    return {
      native,
      operation,
      picker: PickerClient.fromNative(native),
      fail,
      commit() {
        if (terminal) {
          return () => {};
        }

        terminal = true;

        return () => completion.resolve(undefined);
      },
    };
  }

  it("wraps picked entries and passes dismissals through", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    expectHiddenNativeSlot(picker);
    expect(await picker.pickFile()).toBeUndefined();
    expect(await picker.pickFiles()).toEqual([]);
    expect(await picker.pickDirectory()).toBeUndefined();

    native.pickFile.mockResolvedValue(fakeFile("file:///picked/a.txt"));
    native.pickFiles.mockResolvedValue([
      fakeFile("file:///picked/a.txt"),
      fakeFile("file:///picked/b.txt"),
    ]);
    native.pickDirectory.mockResolvedValue(fakeDirectory("file:///picked/dir/"));
    const operation = fakeOperation();
    native.createOperation.mockReturnValueOnce(operation);
    const file = await picker.pickFile({ types: ["image/*"], mode: "open" });
    expect(file).toBeInstanceOf(File);
    expect(file?.uri).toBe("file:///picked/a.txt");
    expect(native.pickFile).toHaveBeenLastCalledWith(
      operation,
      {
        types: ["image/*"],
        mode: "open",
        initialDirectory: undefined,
      },
      undefined,
    );
    expect((await picker.pickFiles()).map((entry) => entry.uri)).toEqual([
      "file:///picked/a.txt",
      "file:///picked/b.txt",
    ]);
    expect(await picker.pickDirectory()).toBeInstanceOf(Directory);
  });

  it("unwraps initialDirectory and keeps AbortSignal out of every native request", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const start = fakeDirectory("file:///start/");
    const controller = new AbortController();
    const options = { initialDirectory: Directory.fromNative(start), signal: controller.signal };
    await picker.pickFile({ ...options, types: ["text/plain"], mode: "copy" });
    await picker.pickFiles({ ...options, types: [], mode: "open" });
    await picker.pickDirectory(options);

    const operations = native.createOperation.mock.results.flatMap((result) =>
      result.type === "return" ? [result.value] : [],
    );

    expect(new Set(operations).size).toBe(3);
    expect(native.pickFile).toHaveBeenCalledWith(
      operations[0],
      {
        initialDirectory: { entry: start },
        types: ["text/plain"],
        mode: "copy",
      },
      undefined,
    );
    expect(native.pickFiles).toHaveBeenCalledWith(
      operations[1],
      {
        initialDirectory: { entry: start },
        types: [],
        mode: "open",
      },
      undefined,
    );
    expect(native.pickDirectory).toHaveBeenCalledWith(operations[2], {
      initialDirectory: { entry: start },
    });
  });

  it.each([
    {
      name: "pickFile",
      start(native: jest.Mocked<PickerSpec>, picker: PickerClient, onImportStart: jest.Mock) {
        const pending = deferred<FileSpec | undefined>();
        native.pickFile.mockReturnValueOnce(pending.promise);
        const run = picker.pickFile({ onImportStart });

        return {
          run,
          notify: native.pickFile.mock.calls[0][2],
          finish: () => pending.resolve(undefined),
          openNotify: async () => {
            await picker.pickFile({ mode: "open", onImportStart: jest.fn() });

            return native.pickFile.mock.calls[1][2];
          },
        };
      },
    },
    {
      name: "pickFiles",
      start(native: jest.Mocked<PickerSpec>, picker: PickerClient, onImportStart: jest.Mock) {
        const pending = deferred<Array<FileSpec>>();
        native.pickFiles.mockReturnValueOnce(pending.promise);
        const run = picker.pickFiles({ onImportStart });

        return {
          run,
          notify: native.pickFiles.mock.calls[0][2],
          finish: () => pending.resolve([]),
          openNotify: async () => {
            await picker.pickFiles({ mode: "open", onImportStart: jest.fn() });

            return native.pickFiles.mock.calls[1][2];
          },
        };
      },
    },
  ])("$name gates onImportStart until settlement and omits it in open mode", async (entry) => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const onImportStart = jest.fn();
    const handle = entry.start(native, picker, onImportStart);

    expect(handle.notify).toBeDefined();
    handle.notify?.(3);
    expect(onImportStart).toHaveBeenCalledTimes(1);
    expect(onImportStart).toHaveBeenLastCalledWith(3);

    handle.finish();
    await handle.run;
    handle.notify?.(3);
    expect(onImportStart).toHaveBeenCalledTimes(1);

    expect(await handle.openNotify()).toBeUndefined();
  });

  it("wraps picked media and passes dismissals through", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    expect(await picker.pickMediaFile()).toBeUndefined();
    expect(await picker.pickMediaFiles()).toEqual([]);

    native.pickMediaFile.mockResolvedValue(fakeFile("file:///picked/IMG_0001.HEIC"));
    native.pickMediaFiles.mockResolvedValue([
      fakeFile("file:///picked/IMG_0001.HEIC"),
      fakeFile("file:///picked/IMG_0002.MOV"),
    ]);
    const photo = await picker.pickMediaFile();
    expect(photo).toBeInstanceOf(File);
    expect(photo?.uri).toBe("file:///picked/IMG_0001.HEIC");
    expect((await picker.pickMediaFiles()).map((entry) => entry.uri)).toEqual([
      "file:///picked/IMG_0001.HEIC",
      "file:///picked/IMG_0002.MOV",
    ]);
  });

  it("sends kinds and limit to native, treating an empty kinds like a missing one", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const controller = new AbortController();
    await picker.pickMediaFile({ kinds: ["video"], signal: controller.signal });
    await picker.pickMediaFiles({ kinds: ["image", "video"], limit: 5 });
    await picker.pickMediaFiles({ kinds: [], limit: 1 });
    await picker.pickMediaFile({ kinds: [] });
    await picker.pickMediaFile();

    expect(native.pickMediaFile.mock.calls.map((args) => args[1])).toEqual([
      { kinds: ["video"] },
      { kinds: undefined },
      undefined,
    ]);
    expect(native.pickMediaFiles.mock.calls.map((args) => args[1])).toEqual([
      { kinds: ["image", "video"], limit: 5 },
      { kinds: undefined, limit: 1 },
    ]);
  });

  it("asks for a picked photo's location only when Android is told to", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    await picker.pickMediaFile({ android: { requestLocation: true } });
    await picker.pickMediaFile({ android: { requestLocation: false } });
    await picker.pickMediaFile({ android: {} });
    await picker.pickMediaFiles({ limit: 2, android: { requestLocation: true } });

    expect(native.pickMediaFile.mock.calls.map((args) => args[1]?.androidRequestLocation)).toEqual([
      true,
      false,
      undefined,
    ]);
    expect(native.pickMediaFiles.mock.calls.map((args) => args[1])).toEqual([
      { limit: 2, androidRequestLocation: true },
    ]);
  });

  it.each(["pickMediaFile", "pickMediaFiles"] as const)(
    "%s rejects a location request that is not a boolean before any native call",
    async (method) => {
      const native = fakePicker();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately malformed; the pick must reject it
      const options = JSON.parse('{"android":{"requestLocation":"yes"}}') as PickMediaOptions;
      const error = await rejection(PickerClient.fromNative(native)[method](options));
      expect(error.code).toBe("invalidArgument");
      expect(error.message).toContain("android.requestLocation");
      expect(native.createOperation).not.toHaveBeenCalled();
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects limit %p before any native call",
    async (limit) => {
      const native = fakePicker();
      const result = PickerClient.fromNative(native).pickMediaFiles({ limit });
      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("invalidArgument");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native.pickMediaFiles).not.toHaveBeenCalled();
    },
  );

  it.each(["pickMediaFile", "pickMediaFiles"] as const)(
    "%s rejects a kind other than image or video before any native call",
    async (method) => {
      const native = fakePicker();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately invalid; JS can pass any string
      const kinds = JSON.parse('["image","audio"]') as Array<MediaKind>;
      const result = PickerClient.fromNative(native)[method]({ kinds });
      expect((await rejection(result)).code).toBe("invalidArgument");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native[method]).not.toHaveBeenCalled();
    },
  );

  it("forwards the native import start count to onImportStart", async () => {
    const native = fakePicker();
    native.pickMediaFiles.mockImplementation(async (_operation, _request, onImportStart) => {
      onImportStart(2);

      return [fakeFile("file:///picked/a.heic"), fakeFile("file:///picked/b.mov")];
    });
    const onImportStart = jest.fn<void, [number]>();
    const picked = await PickerClient.fromNative(native).pickMediaFiles({ onImportStart });
    expect(picked).toHaveLength(2);
    expect(onImportStart).toHaveBeenCalledTimes(1);
    expect(onImportStart).toHaveBeenCalledWith(2);
  });

  it("gives native a listener to call when the caller passes no onImportStart", async () => {
    const native = fakePicker();
    native.pickMediaFile.mockImplementation(async (_operation, _request, onImportStart) => {
      onImportStart(1);

      return fakeFile("file:///picked/a.heic");
    });
    expect((await PickerClient.fromNative(native).pickMediaFile())?.uri).toBe(
      "file:///picked/a.heic",
    );
  });

  it("exports through the native file, unwraps the initial directory, and wraps the destination", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const source = fakeFile("file:///documents/report.pdf");
    const start = fakeDirectory("file:///start/");
    const firstOperation = fakeOperation();
    const secondOperation = fakeOperation();
    native.createOperation.mockReturnValueOnce(firstOperation).mockReturnValueOnce(secondOperation);
    expect(await picker.exportFile(File.fromNative(source))).toBeUndefined();
    expect(native.exportFile).toHaveBeenLastCalledWith(
      firstOperation,
      { entry: source },
      undefined,
    );

    native.exportFile.mockResolvedValueOnce(fakeFile("file:///exported/report.pdf"));
    const controller = new AbortController();

    const exported = await picker.exportFile(File.fromNative(source), {
      suggestedName: "report (copy).pdf",
      initialDirectory: Directory.fromNative(start),
      signal: controller.signal,
    });

    expect(exported).toBeInstanceOf(File);
    expect(exported?.uri).toBe("file:///exported/report.pdf");
    expect(native.exportFile).toHaveBeenLastCalledWith(
      secondOperation,
      { entry: source },
      { suggestedName: "report (copy).pdf", initialDirectory: { entry: start } },
    );
  });

  it("rejects foreign entries and directories as export sources before any native call", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately forged; exportFile must reject it
    const foreign = JSON.parse('{"uri":"file:///x.txt","isDirectory":false}') as File;

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory as a File; exportFile must reject it
    const directory = Object.assign(
      JSON.parse("{}"),
      Directory.fromNative(fakeDirectory("file:///dir/")),
    ) as File;

    for (const input of [foreign, directory]) {
      const result = picker.exportFile(input);
      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("invalidArgument");
    }

    expect(native.createOperation).not.toHaveBeenCalled();
    expect(native.exportFile).not.toHaveBeenCalled();
  });

  it.each(["", ".", "..", "a/b", "nested/../up", "tab\there", "bell\u0007"])(
    "rejects the unusable suggestedName %j before any native call",
    async (suggestedName) => {
      const native = fakePicker();
      const picker = PickerClient.fromNative(native);

      const result = picker.exportFile(File.fromNative(fakeFile("file:///a.txt")), {
        suggestedName,
      });

      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("invalidArgument");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native.exportFile).not.toHaveBeenCalled();
    },
  );

  it("passes usable suggested names, including spaces and Unicode, to native unchanged", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);

    for (const suggestedName of ["report.pdf", "naive-résumé-日本.txt", "with spaces", ".hidden"]) {
      await picker.exportFile(File.fromNative(fakeFile("file:///a.txt")), { suggestedName });
      expect(native.exportFile.mock.lastCall?.[2]).toEqual({
        suggestedName,
        initialDirectory: undefined,
      });
    }
  });

  /** Every chooser method shares runPick; exportFile additionally needs a source File argument. */
  const sourceFile = File.fromNative(fakeFile("file:///source/a.txt"));

  function call(picker: PickerClient, method: PickerMethod, options?: PickerCallOptions) {
    if (method === "exportFile") {
      return picker.exportFile(sourceFile, options);
    }

    return picker[method](options);
  }

  describe.each([
    "pickFile",
    "pickFiles",
    "pickDirectory",
    "exportFile",
    "pickMediaFile",
    "pickMediaFiles",
  ] as const)("%s", (method) => {
    it("rejects a pre-aborted signal before creating an operation or calling the chooser", async () => {
      const native = fakePicker();
      const controller = new AbortController();
      controller.abort();
      const result = call(PickerClient.fromNative(native), method, { signal: controller.signal });
      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("cancelled");
      expect(native.createOperation).not.toHaveBeenCalled();
      expect(native.pickFile).not.toHaveBeenCalled();
      expect(native.pickFiles).not.toHaveBeenCalled();
      expect(native.pickDirectory).not.toHaveBeenCalled();
      expect(native.exportFile).not.toHaveBeenCalled();
      expect(native.pickMediaFile).not.toHaveBeenCalled();
      expect(native.pickMediaFiles).not.toHaveBeenCalled();
    });

    it("removes the abort listener after successful native completion", async () => {
      const { native, operation, picker, commit } = pendingPicker();
      const { controller, expectDetached } = observedSignal();
      const result = call(picker, method, { signal: controller.signal });
      expect(native.createOperation).toHaveBeenCalledTimes(1);
      expect(native[method].mock.calls[0][0]).toBe(operation);
      commit()();
      const picked = await result;

      const expected = {
        pickFile: expect.any(File),
        pickFiles: [expect.any(File)],
        pickDirectory: expect.any(Directory),
        exportFile: expect.any(File),
        pickMediaFile: expect.any(File),
        pickMediaFiles: [expect.any(File)],
      };

      expect(picked).toEqual(expected[method]);
      expectDetached();
      controller.abort();
      expect(operation.cancel).not.toHaveBeenCalled();
    });

    it("removes the abort listener after normal chooser dismissal", async () => {
      const native = fakePicker();
      const operation = fakeOperation();
      native.createOperation.mockReturnValueOnce(operation);
      const { controller, expectDetached } = observedSignal();

      const result = await call(PickerClient.fromNative(native), method, {
        signal: controller.signal,
      });

      expect(result).toEqual(
        method === "pickFiles" || method === "pickMediaFiles" ? [] : undefined,
      );
      expectDetached();
      controller.abort();
      expect(native.createOperation).toHaveBeenCalledTimes(1);
      expect(operation.cancel).not.toHaveBeenCalled();
    });

    it("wraps a native rejection and removes the abort listener after failure", async () => {
      const { operation, picker, fail } = pendingPicker();
      const { controller, expectDetached } = observedSignal();
      const result = call(picker, method, { signal: controller.signal });
      const error = rejection(result);
      fail(nativeFailure("permissionDenied"));
      expect(await error).toMatchObject({
        code: "permissionDenied",
        message: "permissionDenied: native detail",
      });
      expectDetached();
      controller.abort();
      expect(operation.cancel).not.toHaveBeenCalled();
    });

    it("wraps a synchronous native throw as a rejection and removes the abort listener", async () => {
      const native = fakePicker();
      const operation = fakeOperation();
      native.createOperation.mockReturnValueOnce(operation);
      native[method].mockImplementation(() => {
        throw nativeFailure("invalidArgument");
      });
      const { controller, expectDetached } = observedSignal();
      const result = call(PickerClient.fromNative(native), method, { signal: controller.signal });
      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("invalidArgument");
      expectDetached();
      controller.abort();
      expect(native.createOperation).toHaveBeenCalledTimes(1);
      expect(operation.cancel).not.toHaveBeenCalled();
    });

    it("rejects operation-creation failures asynchronously without invoking the chooser", async () => {
      const native = fakePicker();
      native.createOperation.mockImplementation(() => {
        throw nativeFailure("ioError");
      });
      const result = call(PickerClient.fromNative(native), method);
      expect(result).toBeInstanceOf(Promise);
      expect((await rejection(result)).code).toBe("ioError");
      expect(native[method]).not.toHaveBeenCalled();
    });

    it("aborts through the native operation before provider completion and ignores late callbacks", async () => {
      const { picker, operation, commit, fail } = pendingPicker();
      const { controller, expectDetached } = observedSignal();
      const result = call(picker, method, { signal: controller.signal });
      const fulfilled = jest.fn();
      const rejected = jest.fn<void, [FileSystemError]>();
      const settled = result.then(fulfilled, rejected);

      controller.abort();
      // Settles before any provider callback: no timer or late completion is needed to reject.
      await settled;
      expect(operation.cancel).toHaveBeenCalledTimes(1);
      expect(rejected).toHaveBeenCalledTimes(1);
      expect(rejected).toHaveBeenCalledWith(expect.any(FileSystemError));
      expect(rejected.mock.calls[0][0].code).toBe("cancelled");
      expect(fulfilled).not.toHaveBeenCalled();
      expectDetached();

      commit()(); // Late successful provider callback.
      fail(nativeFailure("ioError")); // Late provider failure.
      await settled;
      expect(rejected).toHaveBeenCalledTimes(1);
      expect(fulfilled).not.toHaveBeenCalled();
    });

    it("preserves native committed success when abort arrives before Promise delivery", async () => {
      const { picker, operation, commit } = pendingPicker();
      const { controller, expectDetached } = observedSignal();
      const result = call(picker, method, { signal: controller.signal });
      const deliver = commit();
      controller.abort();
      expect(operation.cancel).toHaveBeenCalledTimes(1);
      // Native already committed, so cancellation cannot change it (Promise.race would reject).
      deliver();
      const picked = await result;

      const expected = {
        pickFile: expect.objectContaining({ uri: "file:///picked/a.txt" }),
        pickFiles: [expect.objectContaining({ uri: "file:///picked/a.txt" })],
        pickDirectory: expect.objectContaining({ uri: "file:///picked/dir/" }),
        exportFile: expect.objectContaining({ uri: "file:///exported/a.txt" }),
        pickMediaFile: expect.objectContaining({ uri: "file:///picked/IMG_0001.HEIC" }),
        pickMediaFiles: [expect.objectContaining({ uri: "file:///picked/IMG_0001.HEIC" })],
      };

      expect(picked).toEqual(expected[method]);
      expectDetached();
    });
  });

  describe.each(["pickFile", "pickFiles", "pickDirectory", "exportFile"] as const)(
    "%s",
    (method) => {
      it("rejects a foreign initialDirectory asynchronously before any native call", async () => {
        const native = fakePicker();
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- forged on purpose; the picker must reject it
        const foreign = JSON.parse('{"uri":"file:///x/","isDirectory":true}') as Directory;
        const result = call(PickerClient.fromNative(native), method, { initialDirectory: foreign });
        expect(result).toBeInstanceOf(Promise);
        expect((await rejection(result)).code).toBe("invalidArgument");
        expect(native.createOperation).not.toHaveBeenCalled();
        expect(native[method]).not.toHaveBeenCalled();
      });
    },
  );

  it("awaits native persistence for files and directories before exposing their tokens", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const file = fakeFile("file:///picked/a.txt");
    const saved = deferred<string>();
    native.persist.mockReturnValueOnce(saved.promise);
    const result = picker.persist(File.fromNative(file));
    expect(result).toBeInstanceOf(Promise);
    expect(native.persist).toHaveBeenCalledWith({ entry: file });
    saved.resolve(token);
    expect(await result).toBe(token);

    const directory = fakeDirectory("file:///picked/dir/");
    expect(await picker.persist(Directory.fromNative(directory))).toBe(token);
    expect(native.persist).toHaveBeenLastCalledWith({ entry: directory });
  });

  it("lists saved registrations without restoring their documents or starting a chooser", async () => {
    const native = fakePicker();
    const rows = [{ token, basename: "a.txt", isDirectory: false }];
    Object.assign(native, { listRegistrations: jest.fn().mockResolvedValue(rows) });
    const picker = PickerClient.fromNative(native);
    const result = picker.listRegistrations();
    expect(result).toBeInstanceOf(Promise);
    expect(await result).toBe(rows);
    expect(native.restore).not.toHaveBeenCalled();
    expect(native.createOperation).not.toHaveBeenCalled();
  });

  it("awaits restore and wraps usable file and directory results by kind", async () => {
    const native = fakePicker();
    const picker = PickerClient.fromNative(native);
    const restored = deferred<FileSystemEntrySpec>();
    native.restore.mockReturnValueOnce(restored.promise);
    const result = picker.restore(token);
    expect(result).toBeInstanceOf(Promise);
    restored.resolve(fakeFile("file:///restored/a.txt"));
    const restoredFile = await result;
    expect(restoredFile).toBeInstanceOf(File);
    expect(restoredFile.uri).toBe("file:///restored/a.txt");

    if (restoredFile.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restoredFile.text()).toBe("text");

    native.restore.mockResolvedValue(fakeDirectory("file:///restored/dir/"));
    const restoredDirectory = await picker.restore(token);
    expect(restoredDirectory).toBeInstanceOf(Directory);
    expect(restoredDirectory.uri).toBe("file:///restored/dir/");

    if (!restoredDirectory.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    expect(await restoredDirectory.list()).toEqual([]);
    expect(native.restore).toHaveBeenCalledWith(token);
  });

  it("returns a Promise for forget and waits for native durable invalidation", async () => {
    const native = fakePicker();
    const forgotten = deferred<void>();
    native.forget.mockReturnValue(forgotten.promise);
    const result = PickerClient.fromNative(native).forget(token);
    expect(result).toBeInstanceOf(Promise);
    expect(native.forget).toHaveBeenCalledWith(token);
    // Releasing the deferred with a failure catches wrappers that fire-and-forget.
    const error = rejection(result);
    forgotten.reject(nativeFailure("ioError"));
    expect((await error).code).toBe("ioError");

    native.forget.mockResolvedValue(undefined);
    expect(await PickerClient.fromNative(native).forget(token)).toBeUndefined();
  });

  it("rejects a foreign entry in persist asynchronously before calling native", async () => {
    const native = fakePicker();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- deliberately forged; persist must reject it
    const foreign = JSON.parse('{"uri":"file:///x.txt","isDirectory":false}') as File;
    const result = PickerClient.fromNative(native).persist(foreign);
    expect(result).toBeInstanceOf(Promise);
    expect((await rejection(result)).code).toBe("invalidArgument");
    expect(native.persist).not.toHaveBeenCalled();
    expect(native.createOperation).not.toHaveBeenCalled();
  });

  it.each(["throw", "reject"] as const)(
    "converts native %s saved-access failures to async FileSystemError rejections",
    async (failure) => {
      const native = fakePicker();
      const picker = PickerClient.fromNative(native);
      const file = File.fromNative(fakeFile("file:///picked/a.txt"));

      const cases = [
        { method: "persist", code: "permissionDenied", call: () => picker.persist(file) },
        { method: "listRegistrations", code: "ioError", call: () => picker.listRegistrations() },
        { method: "restore", code: "notFound", call: () => picker.restore(token) },
        { method: "forget", code: "ioError", call: () => picker.forget(token) },
      ] as const;

      for (const { method, code, call: invoke } of cases) {
        const error = nativeFailure(code);

        if (failure === "throw") {
          native[method].mockImplementation(() => {
            throw error;
          });
        } else {
          native[method].mockRejectedValue(error);
        }

        const result = invoke();
        expect(result).toBeInstanceOf(Promise);
        expect(await rejection(result)).toMatchObject({ code, message: error.message });
      }
    },
  );

  it("does not forget a registration when native restore fails", async () => {
    const native = fakePicker();
    native.restore.mockRejectedValueOnce(nativeFailure("permissionDenied"));
    const picker = PickerClient.fromNative(native);
    expect((await rejection(picker.restore(token))).code).toBe("permissionDenied");
    expect(native.forget).not.toHaveBeenCalled();
    expect(await picker.restore(token)).toBeInstanceOf(File);
    expect(native.restore).toHaveBeenNthCalledWith(2, token);
  });
});

describe("Publish wrapper cancellation and errors", () => {
  it("connects AbortSignal to native cancel and removes the listener on settlement", async () => {
    const native = fakeFactory();
    const operation = native.createPublishOperation();
    native.createPublishOperation.mockReturnValue(operation);
    let finish: ((file: FileSpec) => void) | undefined;
    native.publish.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const factory = FileSystemClient.fromNative(native);
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    const source = fakeFile("file:///source.txt");

    const pending = factory.publish(File.fromNative(source), {
      name: "Report.txt",
      signal: controller.signal,
    });

    controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    expect(native.publish).toHaveBeenCalledWith(
      operation,
      { entry: source },
      { name: "Report.txt", folder: undefined },
    );

    if (finish === undefined) {
      throw new Error("Native publish was not started");
    }

    finish(fakeFile("file:///documents/Report.txt"));
    expect((await pending).basename).toBe("Report.txt");
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("rejects a pre-aborted signal before allocating a native operation", async () => {
    const native = fakeFactory();
    const controller = new AbortController();
    controller.abort();
    await expect(
      FileSystemClient.fromNative(native).publish(File.fromNative(fakeFile("file:///source.txt")), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(native.createPublishOperation).not.toHaveBeenCalled();
    expect(native.publish).not.toHaveBeenCalled();
  });

  it("converts native errors and removes the cancellation listener after rejection", async () => {
    const native = fakeFactory();
    native.publish.mockRejectedValue(new Error("permissionDenied: missing host key"));
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    await expect(
      FileSystemClient.fromNative(native).publish(File.fromNative(fakeFile("file:///source.txt")), {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "permissionDenied" });
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

describe("Hash signal wiring", () => {
  const operation = fakeRequestOperation();

  const create = jest.fn(() => operation);
  beforeEach(() => {
    create.mockClear();
    operation.cancel.mockClear();
    setRequestOperationFactory(create);
  });

  it("does no native work for a pre-aborted signal", async () => {
    const native = fakeFile("file:///hash.txt");
    const controller = new AbortController();
    controller.abort();
    await expect(
      File.fromNative(native).hash("sha256", { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(create).not.toHaveBeenCalled();
    expect(native.hash).not.toHaveBeenCalled();
  });

  it("checks for an abort during listener registration", async () => {
    const native = fakeFile("file:///hash.txt");
    const controller = new AbortController();
    jest.spyOn(controller.signal, "addEventListener").mockImplementation(() => controller.abort());
    const remove = jest.spyOn(controller.signal, "removeEventListener");
    expect(await File.fromNative(native).hash("sha256", { signal: controller.signal })).toBe("abc");
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it.each([false, true])("detaches the listener after settlement (failure: %s)", async (fails) => {
    const native = fakeFile("file:///hash.txt");
    const result = deferred<string>();
    native.hash.mockReturnValue(result.promise);
    const signal = observedSignal();
    const pending = File.fromNative(native).hash("sha256", { signal: signal.controller.signal });

    const outcome = pending.then(
      () => "resolved",
      () => "rejected",
    );

    signal.controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    // No onProgress means no native callback, so native skips the size probe.
    expect(native.hash).toHaveBeenCalledWith("sha256", operation, undefined);

    if (fails) {
      result.reject(nativeFailure("ioError"));
    } else {
      result.resolve("digest");
    }

    expect(await outcome).toBe(fails ? "rejected" : "resolved");
    signal.expectDetached();
  });
});

describe("Hash progress gate", () => {
  it.each([false, true])(
    "forwards updates until the hash settles, then drops them (failure: %s)",
    async (fails) => {
      const native = fakeFile("file:///hash.txt");
      const result = deferred<string>();
      native.hash.mockReturnValue(result.promise);
      const onProgress = jest.fn();
      const pending = File.fromNative(native).hash("sha256", { onProgress });

      const outcome = pending.then(
        () => "resolved",
        () => "rejected",
      );

      const notify = native.hash.mock.calls[0][2];
      notify?.({ bytesDone: 10, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledWith({ bytesDone: 10, totalBytes: 20 });

      if (fails) {
        result.reject(nativeFailure("cancelled"));
      } else {
        result.resolve("digest");
      }

      expect(await outcome).toBe(fails ? "rejected" : "resolved");
      notify?.({ bytesDone: 20, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledTimes(1);
    },
  );

  it("delivers final progress recorded on the operation before resolving", async () => {
    const native = fakeFile("file:///hash.txt");
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const result = deferred<string>();
    native.hash.mockReturnValue(result.promise);
    const events: Array<string> = [];

    const onProgress = jest.fn((progress: { bytesDone: number; totalBytes?: number }) => {
      events.push(`progress:${progress.bytesDone}/${String(progress.totalBytes)}`);
    });

    const pending = File.fromNative(native)
      .hash("sha256", { onProgress })
      .then((digest) => {
        events.push(`resolved:${digest}`);

        return digest;
      });

    Object.assign(operation, { finalBytesDone: 20, finalTotalBytes: 20 });
    result.resolve("digest");

    expect(await pending).toBe("digest");
    expect(events).toEqual(["progress:20/20", "resolved:digest"]);
  });

  it("delivers final progress with an unknown total and skips it on rejection", async () => {
    const native = fakeFile("file:///hash.txt");
    const okOperation = fakeRequestOperation();
    setRequestOperationFactory(() => okOperation);
    const okResult = deferred<string>();
    native.hash.mockReturnValueOnce(okResult.promise);
    const onProgress = jest.fn();
    const okPending = File.fromNative(native).hash("sha256", { onProgress });
    Object.assign(okOperation, { finalBytesDone: 20, finalTotalBytes: undefined });
    okResult.resolve("digest");

    expect(await okPending).toBe("digest");
    expect(onProgress).toHaveBeenCalledWith({ bytesDone: 20, totalBytes: undefined });

    const failOperation = fakeRequestOperation();
    setRequestOperationFactory(() => failOperation);
    const failResult = deferred<string>();
    native.hash.mockReturnValueOnce(failResult.promise);
    const failProgress = jest.fn();
    const failPending = File.fromNative(native).hash("sha256", { onProgress: failProgress });
    Object.assign(failOperation, { finalBytesDone: 20, finalTotalBytes: 20 });
    failResult.reject(nativeFailure("cancelled"));

    await expect(failPending).rejects.toMatchObject({ code: "cancelled" });
    expect(failProgress).not.toHaveBeenCalled();
  });

  it("still resolves when onProgress throws on the final delivery", async () => {
    const native = fakeFile("file:///hash.txt");
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const result = deferred<string>();
    native.hash.mockReturnValue(result.promise);
    const boom = new Error("listener failed");
    const scheduled: Array<() => void> = [];

    const microtaskSpy = jest.spyOn(globalThis, "queueMicrotask").mockImplementation((callback) => {
      scheduled.push(callback);
    });

    try {
      const pending = File.fromNative(native).hash("sha256", {
        onProgress: () => {
          throw boom;
        },
      });

      Object.assign(operation, { finalBytesDone: 20, finalTotalBytes: 20 });
      result.resolve("digest");

      expect(await pending).toBe("digest");
      expect(scheduled).toHaveLength(1);
      expect(() => scheduled[0]()).toThrow(boom);
    } finally {
      microtaskSpy.mockRestore();
    }
  });
});

describe("Copy signal wiring", () => {
  it("does no native work for a pre-aborted signal", async () => {
    const native = fakeFile("file:///source.txt");
    const destination = File.fromNative(fakeFile("file:///destination.txt"));
    const controller = new AbortController();
    controller.abort();
    await expect(
      File.fromNative(native).copy(destination, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(native.copy).not.toHaveBeenCalled();
  });

  it.each([false, true])("detaches the listener after settlement (failure: %s)", async (fails) => {
    const native = fakeFile("file:///source.txt");
    const destination = File.fromNative(fakeFile("file:///destination.txt"));
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const result = deferred<void>();
    native.copy.mockReturnValue(result.promise);
    const signal = observedSignal();
    const pending = File.fromNative(native).copy(destination, { signal: signal.controller.signal });

    const outcome = pending.then(
      () => "resolved",
      () => "rejected",
    );

    signal.controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);

    if (fails) {
      result.reject(nativeFailure("ioError"));
    } else {
      result.resolve();
    }

    expect(await outcome).toBe(fails ? "rejected" : "resolved");
    signal.expectDetached();
  });
});

describe("Copy progress gate", () => {
  it.each([false, true])(
    "forwards updates until the copy settles, then drops them (failure: %s)",
    async (fails) => {
      const native = fakeFile("file:///source.txt");
      const destination = File.fromNative(fakeFile("file:///destination.txt"));
      const result = deferred<void>();
      native.copy.mockReturnValue(result.promise);
      const onProgress = jest.fn();
      const pending = File.fromNative(native).copy(destination, { onProgress });

      const outcome = pending.then(
        () => "resolved",
        () => "rejected",
      );

      const notify = native.copy.mock.calls[0][3];
      notify?.({ bytesDone: 10, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledWith({ bytesDone: 10, totalBytes: 20 });

      if (fails) {
        result.reject(nativeFailure("cancelled"));
      } else {
        result.resolve();
      }

      expect(await outcome).toBe(fails ? "rejected" : "resolved");
      notify?.({ bytesDone: 20, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledTimes(1);
    },
  );

  it("passes onProgress through each listing route", async () => {
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);

    // Each route reports one update while it runs, so the caller hears it only if it was passed on.
    const copy = stub<DirectoryListing["copyTo"]>((...args) => {
      args[4]?.({ bytesDone: 1 });

      return Promise.resolve();
    });

    const copyFrom = stub<DirectoryListing["copyFrom"]>((...args) => {
      args[4]?.({ bytesDone: 2 });

      return Promise.resolve();
    });

    const copyBetween = stub<DirectoryListing["copyBetween"]>((...args) => {
      args[5]?.({ bytesDone: 3 });

      return Promise.resolve();
    });

    const listing = {
      ...fakeListing([
        fakeEntry("file:///root/a.txt", false),
        fakeEntry("file:///root/sub/", true),
      ]),
      copyTo: copy,
      copyFrom,
      copyBetween,
    };

    const root = fakeDirectory("file:///root/");
    root.list.mockResolvedValue(listing);
    const [listedFile, listedDirectory] = await Directory.fromNative(root).list();

    if (listedFile === undefined || listedDirectory === undefined) {
      throw new Error("Missing listed children");
    }

    const plainFile = fakeFile("file:///plain.txt");
    const plainDirectory = fakeDirectory("file:///plain/");
    const onProgress = jest.fn();
    await listedFile.copy(Directory.fromNative(plainDirectory), { onProgress });
    await File.fromNative(plainFile).copy(listedDirectory, { onProgress });
    await listedFile.copy(listedDirectory, { onProgress });

    const request = { overwrite: undefined };
    expect(copy).toHaveBeenCalledWith(0, plainDirectory, operation, request, expect.any(Function));
    expect(copyFrom).toHaveBeenCalledWith(1, plainFile, operation, request, expect.any(Function));

    expect(copyBetween).toHaveBeenCalledWith(
      0,
      listing,
      1,
      operation,
      request,
      expect.any(Function),
    );

    expect(onProgress.mock.calls).toEqual([
      [{ bytesDone: 1 }],
      [{ bytesDone: 2 }],
      [{ bytesDone: 3 }],
    ]);
  });
});

describe("Move signal wiring", () => {
  it("does no native work for a pre-aborted signal", async () => {
    const native = fakeFile("file:///source.txt");
    const destination = File.fromNative(fakeFile("file:///destination.txt"));
    const create = jest.fn(fakeRequestOperation);
    setRequestOperationFactory(create);
    const controller = new AbortController();
    controller.abort();
    await expect(
      File.fromNative(native).move(destination, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(create).not.toHaveBeenCalled();
    expect(native.move).not.toHaveBeenCalled();
  });

  it.each([false, true])("detaches the listener after settlement (failure: %s)", async (fails) => {
    const native = fakeFile("file:///source.txt");
    const destination = File.fromNative(fakeFile("file:///destination.txt"));
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const result = deferred<void>();
    native.move.mockReturnValue(result.promise);
    const signal = observedSignal();
    const pending = File.fromNative(native).move(destination, { signal: signal.controller.signal });

    const outcome = pending.then(
      () => "resolved",
      () => "rejected",
    );

    signal.controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);

    if (fails) {
      result.reject(nativeFailure("cancelled"));
    } else {
      result.resolve();
    }

    expect(await outcome).toBe(fails ? "rejected" : "resolved");
    signal.expectDetached();
  });
});

describe("Move progress gate", () => {
  it.each([false, true])(
    "forwards updates until the move settles, then drops them (failure: %s)",
    async (fails) => {
      const native = fakeFile("file:///source.txt");
      const destination = File.fromNative(fakeFile("file:///destination.txt"));
      const result = deferred<void>();
      native.move.mockReturnValue(result.promise);
      const onProgress = jest.fn();
      const pending = File.fromNative(native).move(destination, { onProgress });

      const outcome = pending.then(
        () => "resolved",
        () => "rejected",
      );

      const notify = native.move.mock.calls[0][3];
      notify?.({ bytesDone: 10, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledWith({ bytesDone: 10, totalBytes: 20 });

      if (fails) {
        result.reject(nativeFailure("cancelled"));
      } else {
        result.resolve();
      }

      expect(await outcome).toBe(fails ? "rejected" : "resolved");
      notify?.({ bytesDone: 20, totalBytes: 20 });
      expect(onProgress).toHaveBeenCalledTimes(1);
    },
  );

  it("passes the operation, overwrite and onProgress through each listing route", async () => {
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);

    // Each route reports one update while it runs, so the caller hears it only if it was passed on.
    const moveTo = stub<DirectoryListing["moveTo"]>((...args) => {
      args[4]?.({ bytesDone: 1 });

      return Promise.resolve();
    });

    const moveFrom = stub<DirectoryListing["moveFrom"]>((...args) => {
      args[4]?.({ bytesDone: 2 });

      return Promise.resolve();
    });

    const moveBetween = stub<DirectoryListing["moveBetween"]>((...args) => {
      args[5]?.({ bytesDone: 3 });

      return Promise.resolve();
    });

    const listing = {
      ...fakeListing([
        fakeEntry("file:///root/a.txt", false),
        fakeEntry("file:///root/sub/", true),
      ]),
      moveTo,
      moveFrom,
      moveBetween,
    };

    const root = fakeDirectory("file:///root/");
    root.list.mockResolvedValue(listing);
    const [listedFile, listedDirectory] = await Directory.fromNative(root).list();

    if (listedFile === undefined || listedDirectory === undefined) {
      throw new Error("Missing listed children");
    }

    const plainFile = fakeFile("file:///plain.txt");
    const plainDirectory = fakeDirectory("file:///plain/");
    const onProgress = jest.fn();
    const options = { overwrite: true, onProgress };
    await listedFile.move(Directory.fromNative(plainDirectory), options);
    await File.fromNative(plainFile).move(listedDirectory, options);
    await listedFile.move(listedDirectory, options);

    const request = { overwrite: true };
    expect(moveTo).toHaveBeenCalledWith(
      0,
      plainDirectory,
      operation,
      request,
      expect.any(Function),
    );
    expect(moveFrom).toHaveBeenCalledWith(1, plainFile, operation, request, expect.any(Function));

    expect(moveBetween).toHaveBeenCalledWith(
      0,
      listing,
      1,
      operation,
      request,
      expect.any(Function),
    );

    expect(onProgress.mock.calls).toEqual([
      [{ bytesDone: 1 }],
      [{ bytesDone: 2 }],
      [{ bytesDone: 3 }],
    ]);
  });
});

describe("Directory request signal wiring", () => {
  const methods = ["getSize", "list", "listInfo"] as const;

  it.each(methods)("%s does no native work for a pre-aborted signal", async (method) => {
    const native = fakeDirectory("file:///root/");
    const create = jest.fn(fakeRequestOperation);
    setRequestOperationFactory(create);
    const controller = new AbortController();
    controller.abort();
    await expect(
      Directory.fromNative(native)[method]({ signal: controller.signal }),
    ).rejects.toMatchObject({ code: "cancelled" });
    expect(create).not.toHaveBeenCalled();
    expect(native[method]).not.toHaveBeenCalled();
  });

  it.each(methods)("%s cancels through its native operation, then detaches", async (method) => {
    const native = fakeDirectory("file:///root/");
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const signal = observedSignal();
    const pending = Directory.fromNative(native)[method]({ signal: signal.controller.signal });
    signal.controller.abort();
    expect(operation.cancel).toHaveBeenCalledTimes(1);
    expect(native[method]).toHaveBeenCalledWith(operation);
    await pending;
    signal.expectDetached();
  });

  it.each(methods)("%s keeps its result when aborted after it resolves", async (method) => {
    const native = fakeDirectory("file:///root/");
    native.getSize.mockResolvedValue(8);
    const operation = fakeRequestOperation();
    setRequestOperationFactory(() => operation);
    const controller = new AbortController();
    const result = await Directory.fromNative(native)[method]({ signal: controller.signal });
    controller.abort();
    expect(operation.cancel).not.toHaveBeenCalled();
    expect(result).toEqual(method === "getSize" ? 8 : []);
  });

  it.each(methods)(
    "a listed directory's %s passes its operation to the listing",
    async (method) => {
      const native = fakeDirectory("file:///root/");

      const listing = {
        ...fakeListing([fakeEntry("file:///root/sub/", true)]),
        getSize: stub<DirectoryListing["getSize"]>(() => Promise.resolve(0)),
        list: stub<DirectoryListing["list"]>(() => Promise.resolve(fakeListing([]))),
        listInfo: stub<DirectoryListing["listInfo"]>(() => Promise.resolve([])),
      };

      native.list.mockResolvedValue(listing);
      const operation = fakeRequestOperation();
      setRequestOperationFactory(() => operation);
      const [child] = await Directory.fromNative(native).list();

      if (child === undefined || !child.isDirectory) {
        throw new Error("Missing listed directory");
      }

      await child[method]({ signal: new AbortController().signal });
      expect(listing[method]).toHaveBeenCalledWith(0, operation);
    },
  );
});
