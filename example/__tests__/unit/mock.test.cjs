jest.mock("react-native-nitro-modules", () => {
  throw new Error("The mock package must not import Nitro");
});

const consumer = require("react-native-nitro-file-manager");

const {
  FileSystem,
  FileSystemError,
  createMockFileSystem,
  createMockFile,
  createMockDirectory,
  createMockFileHandle,
} = require("react-native-nitro-file-manager/mock");

beforeEach(() => {
  Object.assign(FileSystem, createMockFileSystem());
});

test("replaces the consumer package with the published mock without importing Nitro", () => {
  expect(consumer).toBe(require("react-native-nitro-file-manager/mock"));
  expect(consumer.FileSystem).toBe(FileSystem);
  const file = consumer.FileSystem.file("file:///mock/cache/report.txt");
  expect(file.uri).toBe("file:///mock/cache/report.txt");
  expect(file.exists).toBe(false);
});

test("gallery mocks are strict, independent and preserve identifiers and failures", async () => {
  expect(consumer.GalleryClient).toEqual(expect.any(Function));
  const first = consumer.createMockGallery();
  const second = consumer.createMockGallery();
  const file = createMockFile("file:///photo.png");
  await expect(first.save(file)).rejects.toThrow("Gallery.save is not configured");
  first.save.mockResolvedValueOnce("opaque-asset-id");
  await expect(first.save(file)).resolves.toBe("opaque-asset-id");
  expect(first.save).toHaveBeenLastCalledWith(file);
  const error = new FileSystemError("permissionDenied", "Photo library access denied");
  first.save.mockRejectedValueOnce(error);
  await expect(first.save(file)).rejects.toBe(error);
  expect(second.save).not.toHaveBeenCalled();
  Object.assign(consumer.Gallery, consumer.createMockGallery());
  await expect(consumer.Gallery.save(file)).rejects.toThrow("Gallery.save is not configured");
});

test("sharing mocks are independent, strict and configurable without importing Nitro", async () => {
  const { Sharing, SharingClient, createMockSharing } = consumer;
  expect(SharingClient).toEqual(expect.any(Function));
  const first = createMockSharing();
  const second = createMockSharing();
  const file = createMockFile("file:///report.txt");
  expect(first.share).not.toBe(second.share);
  await expect(first.share(file)).rejects.toThrow("Sharing.share is not configured");
  first.share.mockResolvedValue({ outcome: "handed-off", activity: "com.example.Target" });
  await expect(first.share([file, file])).resolves.toEqual({
    outcome: "handed-off",
    activity: "com.example.Target",
  });
  expect(first.share).toHaveBeenLastCalledWith([file, file]);
  const options = { text: "Résumé 日本\nSecond line", subject: "Report" };
  await expect(first.share(file, options)).resolves.toEqual({
    outcome: "handed-off",
    activity: "com.example.Target",
  });
  expect(first.share).toHaveBeenLastCalledWith(file, options);
  expect(second.share).not.toHaveBeenCalled();
  Object.assign(Sharing, createMockSharing());
  await expect(Sharing.share(file)).rejects.toThrow("Sharing.share is not configured");
});

test("an unconfigured share rejects cancelled for an already-aborted signal", async () => {
  const sharing = consumer.createMockSharing();
  const file = createMockFile("file:///report.txt");
  const controller = new AbortController();
  controller.abort();
  const result = sharing.share(file, { signal: controller.signal });
  await expect(result).rejects.toBeInstanceOf(FileSystemError);
  await expect(result).rejects.toMatchObject({ code: "cancelled" });
  await expect(sharing.share(file)).rejects.toThrow("Sharing.share is not configured");
});

test("open-with mocks are strict, independent and preserve outcomes and errors", async () => {
  const first = consumer.createMockSharing();
  const second = consumer.createMockSharing();
  const file = createMockFile("file:///report.pdf");
  expect(first.openWith).not.toBe(second.openWith);
  await expect(first.openWith(file)).rejects.toThrow("Sharing.openWith is not configured");
  first.openWith.mockResolvedValueOnce({ outcome: "handed-off", activity: "com.example.Reader" });
  await expect(first.openWith(file)).resolves.toEqual({
    outcome: "handed-off",
    activity: "com.example.Reader",
  });
  expect(first.openWith).toHaveBeenLastCalledWith(file);
  first.openWith.mockResolvedValueOnce({ outcome: "dismissed" });
  await expect(first.openWith(file)).resolves.toEqual({ outcome: "dismissed" });
  const error = new FileSystemError("noHandler", "No installed app can open this file");
  first.openWith.mockRejectedValueOnce(error);
  await expect(first.openWith(file)).rejects.toBe(error);
  expect(second.openWith).not.toHaveBeenCalled();
  expect(first.share).not.toHaveBeenCalled();
  Object.assign(consumer.Sharing, consumer.createMockSharing());
  await expect(consumer.Sharing.openWith(file)).rejects.toThrow(
    "Sharing.openWith is not configured",
  );
});

test("creates independent roots and fresh file and directory objects for the same URI", () => {
  const first = createMockFileSystem();
  const second = createMockFileSystem();
  expect(first).not.toBe(second);
  expect(first.file).not.toBe(second.file);
  expect(first.appleSharedContainers).not.toBe(second.appleSharedContainers);
  expect(first.cacheDirectory).toBe("file:///mock/cache/");
  expect(first.documentDirectory).toBe("file:///mock/documents/");
  expect(first.bundleDirectory).toBe("file:///mock/bundle/");
  expect(first.getTotalDiskSpace()).toBe(1024 * 1024 * 1024);
  expect(first.getAvailableDiskSpace()).toBe(512 * 1024 * 1024);

  for (const method of ["file", "directory"]) {
    const a = first[method]("file:///mock/item");
    const b = first[method]("file:///mock/item");
    const c = second[method]("file:///mock/item");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(a.remove).not.toBe(b.remove);
    expect(a.uri).toBe("file:///mock/item");
    expect(a.isDirectory).toBe(method === "directory");
  }
});

test("file and directory mocks are instances of the package's classes", async () => {
  const { Directory, File, FileSystemEntry } = consumer;
  const file = createMockFile("file:///mock/a.txt");
  const directory = createMockDirectory("file:///mock/dir/");
  expect(file).toBeInstanceOf(File);
  expect(file).toBeInstanceOf(FileSystemEntry);
  expect(file).not.toBeInstanceOf(Directory);
  expect(directory).toBeInstanceOf(Directory);
  expect(directory).toBeInstanceOf(FileSystemEntry);
  expect(directory).not.toBeInstanceOf(File);
  const root = createMockFileSystem();
  expect(root.file("file:///mock/b.txt")).toBeInstanceOf(File);
  expect(root.directory("file:///mock/b/")).toBeInstanceOf(Directory);
  expect(await root.publish(file)).toBeInstanceOf(File);
});

test("every class member is an own mock, so nothing reaches native code", () => {
  const entries = [createMockFile("file:///mock/a.txt"), createMockDirectory("file:///mock/b/")];

  for (const entry of entries) {
    let prototype = Object.getPrototypeOf(entry);

    while (prototype !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(prototype)) {
        expect([name, Object.hasOwn(entry, name)]).toEqual([name, name !== "constructor"]);
      }

      prototype = Object.getPrototypeOf(prototype);
    }
  }
});

test("housekeeping methods exist on mocks and are unconfigured", () => {
  const file = createMockFile("file:///mock/a.txt");
  const directory = createMockDirectory("file:///mock/dir/");
  expect(() => file.touch()).toThrow(/FileSystemEntry.touch is not configured/);
  expect(() => directory.touch(1)).toThrow(/FileSystemEntry.touch is not configured/);
  expect(() => file.contentUri()).toThrow(/File.contentUri is not configured/);
  expect(createMockFileSystem().noBackupDirectory).toBe("file:///mock/no-backup/");
  file.contentUri.mockReturnValue("content://app/a.txt");
  expect(file.contentUri()).toBe("content://app/a.txt");
});

test("file metadata overrides produce fresh info snapshots", () => {
  const file = createMockFile("file:///mock/report.txt", {
    basename: "custom.txt",
    parentUri: "file:///mock/",
    exists: true,
    size: 12,
    type: "text/plain",
    modificationTime: 200,
  });

  expect(file).toMatchObject({
    basename: "custom.txt",
    parentUri: "file:///mock/",
    size: 12,
    type: "text/plain",
  });
  const snapshot = file.info();
  expect(snapshot).toEqual({
    uri: "file:///mock/report.txt",
    basename: "custom.txt",
    exists: true,
    isDirectory: false,
    size: 12,
    type: "text/plain",
    modificationTime: 200,
  });
  expect("creationTime" in snapshot).toBe(false);
  expect("creationTime" in file).toBe(false);
  expect(file.info()).not.toBe(snapshot);
  snapshot.exists = false;
  expect(file.info().exists).toBe(true);
  expect(createMockFile("file:///missing.txt", { size: 12 }).info()).toEqual({
    uri: "file:///missing.txt",
    basename: "missing.txt",
    exists: false,
    isDirectory: false,
    size: undefined,
    modificationTime: undefined,
  });
});

test("directory metadata supports overrides and trailing-slash basenames", () => {
  expect(createMockDirectory("file:///mock/photos///").basename).toBe("photos");
  expect(createMockFile("file:///mock/photo.jpg").basename).toBe("photo.jpg");

  const directory = createMockDirectory("file:///mock/photos/", {
    basename: "album",
    parentUri: "file:///mock/",
    exists: true,
    modificationTime: 20,
  });

  expect(directory).toMatchObject({ basename: "album", parentUri: "file:///mock/" });
  expect(directory.info()).toEqual({
    uri: "file:///mock/photos/",
    basename: "album",
    exists: true,
    isDirectory: true,
    size: undefined,
    modificationTime: 20,
  });
});

test.each([
  ["File.create", () => createMockFile("file:///a").create()],
  ["Directory.create", () => createMockDirectory("file:///a/").create()],
  ["File.open", () => createMockFile("file:///a").open("read")],
  ["File.readableStream", () => createMockFile("file:///a").readableStream()],
  ["File.writableStream", () => createMockFile("file:///a").writableStream()],
  ["Directory.createFile", () => createMockDirectory("file:///a/").createFile("b")],
  ["Directory.createDirectory", () => createMockDirectory("file:///a/").createDirectory("b")],
  ["FileHandle.getOffset", () => createMockFileHandle().getOffset()],
  ["FileHandle.getSize", () => createMockFileHandle().getSize()],
  ["FileHandle.seek", () => createMockFileHandle().seek(0)],
  ["FileHandle.readBytes", () => createMockFileHandle().readBytes(1)],
  ["FileHandle.writeBytes", () => createMockFileHandle().writeBytes(new ArrayBuffer(1))],
  ["FileHandle.truncate", () => createMockFileHandle().truncate(0)],
])("%s throws synchronously until configured", (name, call) => {
  expect(call).toThrow(`${name} is not configured`);
});

test.each([
  ["remove", []],
  ["copy", [createMockFile("file:///b")]],
  ["move", [createMockFile("file:///b")]],
  ["rename", ["b"]],
  ["text", []],
  ["base64", []],
  ["bytes", []],
  ["writeText", ["hello"]],
  ["writeBase64", ["aGVsbG8="]],
  ["writeBytes", [new ArrayBuffer(1)]],
  ["hash", ["sha256"]],
])("File.%s rejects asynchronously until configured", async (method, args) => {
  const file = createMockFile("file:///a");
  const prefix = ["remove", "copy", "move", "rename"].includes(method) ? "FileSystemEntry" : "File";
  const result = file[method](...args);
  expect(result).toBeInstanceOf(Promise);
  await expect(result).rejects.toThrow(`${prefix}.${method} is not configured`);
});

test("returns configured bytes as an ArrayBuffer", async () => {
  const file = createMockFile("file:///mock/data.bin");
  const bytes = new Uint8Array([0, 127, 255]).buffer;
  file.bytes.mockResolvedValue(bytes);
  const result = await file.bytes();
  expect(result).toBe(bytes);
  expect(result).toBeInstanceOf(ArrayBuffer);
  expect([...new Uint8Array(result)]).toEqual([0, 127, 255]);
});

test("records a Uint8Array passed to File.writeBytes and FileHandle.writeBytes as given", async () => {
  const file = createMockFile("file:///mock/data.bin");
  const handle = createMockFileHandle({ mode: "write" });
  const view = new Uint8Array([9, 1, 2, 9]).subarray(1, 3);
  file.writeBytes.mockResolvedValue(undefined);
  handle.writeBytes.mockImplementation(() => {});
  await expect(file.writeBytes(view, { append: true })).resolves.toBeUndefined();
  handle.writeBytes(view);
  const [[fileBytes, fileOptions]] = file.writeBytes.mock.calls;
  expect(fileBytes).toBe(view);
  expect(fileOptions).toEqual({ append: true });
  expect(handle.writeBytes.mock.calls[0][0]).toBe(view);
});

test("records a configured FileHandle.truncate without simulating the new size", () => {
  const handle = createMockFileHandle({ mode: "readwrite" });
  handle.getSize.mockReturnValue(10);
  handle.truncate.mockImplementation(() => {});
  expect(handle.truncate(4)).toBeUndefined();
  expect(handle.truncate).toHaveBeenCalledWith(4);
  expect(handle.getSize()).toBe(10);
});

test("accepts a configured truncate handle without simulating file changes", () => {
  const file = createMockFile("file:///mock/data.bin", { size: 8 });
  const handle = createMockFileHandle({ mode: "truncate" });
  file.open.mockReturnValue(handle);
  expect(file.open("truncate")).toBe(handle);
  expect(file.open).toHaveBeenCalledWith("truncate");
  expect(handle.mode).toBe("truncate");
  expect(file.size).toBe(8);
});

test("opens a configured handle and records close without simulating native state", () => {
  const file = createMockFile("file:///mock/data.bin");
  const handle = createMockFileHandle({ mode: "read", isOpen: true });
  handle.getOffset.mockReturnValue(2);
  handle.getSize.mockReturnValue(8);
  handle.seek.mockImplementation(() => {});
  const bytes = new Uint8Array([1, 2]).buffer;
  file.open.mockReturnValue(handle);
  handle.readBytes.mockReturnValue(bytes);
  const opened = file.open("read");

  try {
    expect(opened).toBe(handle);
    expect(opened.getOffset()).toBe(2);
    expect(opened.getSize()).toBe(8);
    opened.seek(4);
    expect(opened.readBytes(2)).toBe(bytes);
  } finally {
    opened.close();
  }

  expect(file.open).toHaveBeenCalledWith("read");
  expect(handle.readBytes).toHaveBeenCalledWith(2);
  expect(handle.close).toHaveBeenCalledTimes(1);
  expect(handle.seek).toHaveBeenCalledWith(4);
  expect(handle.getOffset()).toBe(2);
  expect(handle.getSize()).toBe(8);
  expect(handle).toMatchObject({ mode: "read", isOpen: true });
});

test("directory size rejects by default and returns a configured total", async () => {
  const directory = createMockDirectory("file:///mock/");
  await expect(directory.getSize()).rejects.toThrow("Directory.getSize is not configured");
  directory.getSize.mockResolvedValue(123);
  await expect(directory.getSize()).resolves.toBe(123);
});

test("directory list rejects by default and returns explicitly configured entries", async () => {
  const directory = createMockDirectory("file:///mock/");
  await expect(directory.list()).rejects.toThrow("Directory.list is not configured");
  const entries = [createMockFile("file:///mock/a"), createMockDirectory("file:///mock/b/")];
  directory.list.mockResolvedValue(entries);
  expect(await directory.list()).toBe(entries);
});

test("listInfo derives independent snapshots from configured children", async () => {
  const directory = createMockDirectory("file:///mock/", { exists: true });
  const file = createMockFile("file:///mock/a.txt", { exists: true, size: 0, type: "text/plain" });
  const folder = createMockDirectory("file:///mock/sub/", { exists: true });
  directory.list.mockResolvedValue([file, folder]);
  const first = await directory.listInfo();
  expect(first).toEqual([file.info(), folder.info()]);
  expect(first.every((row) => row.exists)).toBe(true);
  expect(first[1].size).toBeUndefined();
  expect(first[1].type).toBeUndefined();
  const second = await directory.listInfo();
  expect(second).not.toBe(first);
  expect(second[0]).not.toBe(first[0]);
  first[0].size = 99;
  expect(second[0].size).toBe(0);
  directory.list.mockResolvedValue([]);
  expect(await directory.listInfo()).toEqual([]);
  expect(second).toHaveLength(2);
});

test("listInfo preserves strict configuration, failures, and direct overrides", async () => {
  const directory = createMockDirectory("file:///mock/");
  await expect(directory.listInfo()).rejects.toThrow("Directory.list is not configured");
  directory.list.mockRejectedValue(new FileSystemError("notFound", "missing directory"));
  await expect(directory.listInfo()).rejects.toMatchObject({ code: "notFound" });
  directory.listInfo.mockResolvedValue([]);
  expect(await directory.listInfo()).toEqual([]);
  expect(createMockFileSystem().externalFilesDirectory).toBeUndefined();
});

test("the publish and gallery save flags default to true and a test can turn them off", () => {
  expect(FileSystem.supportsPublish).toBe(true);
  FileSystem.supportsPublish = false;
  expect(FileSystem.supportsPublish).toBe(false);
  expect(createMockFileSystem().supportsPublish).toBe(true);
  const gallery = consumer.createMockGallery();
  expect(gallery.supportsSave).toBe(true);
  gallery.supportsSave = false;
  expect(gallery.supportsSave).toBe(false);
  expect(consumer.createMockGallery().supportsSave).toBe(true);
});

test("external files volumes default to independent empty arrays", () => {
  const first = createMockFileSystem();
  const second = createMockFileSystem();
  expect(first.externalFilesDirectories).toEqual([]);
  first.externalFilesDirectories.push("file:///external/files/");
  expect(second.externalFilesDirectories).toEqual([]);
});

test("info observes mock file metadata changes without changing old snapshots", () => {
  const file = createMockFile("file:///mock/a.txt", { exists: true, size: 0, type: "text/plain" });
  const before = file.info();
  file.size = 12;
  file.type = "application/json";
  expect(file.info()).toMatchObject({ size: 12, type: "application/json" });
  expect(before).toMatchObject({ size: 0, type: "text/plain" });
  file.exists = false;
  expect(file.info()).toMatchObject({ exists: false, size: undefined, type: "application/json" });
});

test("entry is strict rather than inferring a type from the URI", () => {
  expect(() => FileSystem.entry("file:///mock/folder/")).toThrow(
    "FileSystem.entry is not configured",
  );
  const directory = createMockDirectory("file:///mock/folder/");
  FileSystem.entry.mockReturnValue(directory);
  expect(FileSystem.entry(directory.uri)).toBe(directory);
});

test("findEntry is strict, independent, and configurable for files, directories, and absence", () => {
  const first = createMockFileSystem();
  const second = createMockFileSystem();
  expect(() => first.findEntry("file:///mock/missing")).toThrow(
    "FileSystem.findEntry is not configured",
  );
  const file = createMockFile("file:///mock/file");
  const directory = createMockDirectory("file:///mock/directory/");
  first.findEntry
    .mockReturnValueOnce(file)
    .mockReturnValueOnce(directory)
    .mockReturnValueOnce(undefined);
  expect(first.findEntry(file.uri)).toBe(file);
  expect(first.findEntry(directory.uri)).toBe(directory);
  expect(first.findEntry("file:///mock/missing")).toBeUndefined();
  expect(second.findEntry).not.toHaveBeenCalled();
  expect(() => first.entry(file.uri)).toThrow("FileSystem.entry is not configured");
});

test("configuring one method does not configure related methods or other instances", async () => {
  const first = createMockFile("file:///mock/a");
  const second = createMockFile("file:///mock/a");
  first.text.mockResolvedValue("configured");
  first.writeText.mockResolvedValue(undefined);
  await first.writeText("not simulated");
  expect(await first.text()).toBe("configured");
  expect(first.exists).toBe(false);
  await expect(first.base64()).rejects.toThrow("File.base64 is not configured");
  await expect(second.text()).rejects.toThrow("File.text is not configured");
});

test("rebuilds the root after resetAllMocks while preserving the consumer singleton", async () => {
  const retainedRoot = consumer.FileSystem;
  FileSystem.entry.mockReturnValue(createMockFile("file:///configured"));
  FileSystem.getTotalDiskSpace.mockReturnValue(1);
  FileSystem.cacheDirectory = "file:///changed/";
  jest.resetAllMocks();
  Object.assign(FileSystem, createMockFileSystem());

  expect(consumer.FileSystem).toBe(retainedRoot);
  expect(FileSystem).toBe(retainedRoot);
  expect(retainedRoot.cacheDirectory).toBe("file:///mock/cache/");
  expect(retainedRoot.getTotalDiskSpace()).toBe(1024 * 1024 * 1024);
  expect(() => retainedRoot.entry("file:///configured")).toThrow(
    "FileSystem.entry is not configured",
  );
  const file = retainedRoot.file("file:///fresh");
  expect(file.uri).toBe("file:///fresh");
  await expect(file.text()).rejects.toThrow("File.text is not configured");
  const directory = retainedRoot.directory("file:///fresh/");
  await expect(directory.list()).rejects.toThrow("Directory.list is not configured");
});

describe("Watch mock", () => {
  const { createMockWatchSubscription } = require("react-native-nitro-file-manager/mock");

  test("entries expose an unconfigured watch mock", () => {
    const file = createMockFile("file:///mock/cache/a.txt");
    expect(() => file.watch(() => {})).toThrow(/FileSystemEntry.watch is not configured/);
  });

  test("emits events to the listener and ends on a terminal event for the watched entry", () => {
    const file = createMockFile("file:///mock/cache/a.txt", { exists: true });
    file.watch.mockImplementation((listener) => createMockWatchSubscription(listener, file.uri));
    const seen = [];
    const subscription = file.watch((event) => seen.push(event.type));
    expect(subscription.isActive).toBe(true);
    subscription.emit({ type: "modified", target: file });
    subscription.emit({ type: "deleted", target: file });
    expect(subscription.isActive).toBe(false);
    subscription.emit({ type: "modified", target: file });
    expect(seen).toEqual(["modified", "deleted"]);
  });

  test("remove() ends the subscription and stops delivery", () => {
    const directory = createMockDirectory("file:///mock/cache/dir/", { exists: true });
    const child = createMockFile("file:///mock/cache/dir/a.txt");
    directory.watch.mockImplementation((listener) =>
      createMockWatchSubscription(listener, directory.uri),
    );
    const seen = [];
    const subscription = directory.watch((event) => seen.push(event));
    subscription.emit({ type: "created", target: child });
    subscription.remove();
    subscription.emit({ type: "deleted", target: child });
    expect(subscription.remove).toHaveBeenCalledTimes(1);
    expect(subscription.isActive).toBe(false);
    expect(seen).toHaveLength(1);
    expect(seen[0].target).toBe(child);
  });
});

describe("Picker mock", () => {
  const { Picker, createMockPicker } = require("react-native-nitro-file-manager/mock");

  const token = "nfm-picker:2:ios:a12bc345-6789-4abc-8def-0123456789ab";

  beforeEach(() => {
    Object.assign(Picker, createMockPicker());
  });

  test("exports the consumer picker root", () => {
    expect(consumer.Picker).toBe(Picker);
  });

  test.each([
    ["pickFile", []],
    ["pickFiles", []],
    ["pickDirectory", []],
    ["exportFile", [createMockFile("file:///mock/a.txt")]],
    ["pickMediaFile", []],
    ["pickMediaFiles", []],
    ["persist", [createMockFile("file:///mock/a.txt")]],
    ["restore", [token]],
    ["forget", [token]],
  ])(
    "%s rejects asynchronously by default on both singleton and fresh mocks",
    async (method, args) => {
      for (const picker of [consumer.Picker, createMockPicker()]) {
        // Calling outside an expectation also catches an accidental synchronous throw.
        const result = picker[method](...args);
        expect(result).toBeInstanceOf(Promise);
        await expect(result).rejects.toThrow(`Picker.${method} is not configured`);
      }
    },
  );

  test.each([
    ["pickFile", (signal) => [{ signal }]],
    ["pickFiles", (signal) => [{ signal }]],
    ["pickMediaFile", (signal) => [{ signal }]],
    ["pickMediaFiles", (signal) => [{ signal }]],
    ["pickDirectory", (signal) => [{ signal }]],
    ["exportFile", (signal) => [createMockFile("file:///mock/a.txt"), { signal }]],
  ])("unconfigured %s rejects cancelled for an already-aborted signal", async (method, argsOf) => {
    const controller = new AbortController();
    controller.abort();
    const result = Picker[method](...argsOf(controller.signal));
    await expect(result).rejects.toBeInstanceOf(FileSystemError);
    await expect(result).rejects.toMatchObject({ code: "cancelled" });
    const picked = createMockFile("file:///mock/picked.txt");
    Picker[method].mockResolvedValueOnce(picked);
    await expect(Picker[method](...argsOf(controller.signal))).resolves.toBe(picked);
  });

  test("resolves configured picks and dismissals with the public signal/options shape", async () => {
    const file = createMockFile("file:///mock/documents/picked.pdf", { exists: true, size: 3 });
    const second = createMockFile("file:///mock/documents/second.pdf", { exists: true });
    const directory = createMockDirectory("file:///mock/documents/", { exists: true });
    const controller = new AbortController();

    const onImportStart = jest.fn();

    const options = {
      types: ["application/pdf"],
      mode: "copy",
      initialDirectory: directory,
      signal: controller.signal,
      onImportStart,
    };

    Picker.pickFile.mockResolvedValueOnce(file).mockResolvedValueOnce(undefined);
    expect(await consumer.Picker.pickFile(options)).toBe(file);
    expect(Picker.pickFile).toHaveBeenLastCalledWith(options);
    expect(await Picker.pickFile()).toBeUndefined();

    Picker.pickFiles.mockResolvedValueOnce([file, second]).mockResolvedValueOnce([]);
    expect(await Picker.pickFiles(options)).toEqual([file, second]);
    expect(Picker.pickFiles).toHaveBeenLastCalledWith(options);
    expect(await Picker.pickFiles()).toEqual([]);

    const directoryOptions = { initialDirectory: directory, signal: controller.signal };
    Picker.pickDirectory.mockResolvedValueOnce(directory).mockResolvedValueOnce(undefined);
    expect(await Picker.pickDirectory(directoryOptions)).toBe(directory);
    expect(Picker.pickDirectory).toHaveBeenLastCalledWith(directoryOptions);
    expect(await Picker.pickDirectory()).toBeUndefined();

    const exportOptions = {
      suggestedName: "picked (copy).pdf",
      initialDirectory: directory,
      signal: controller.signal,
    };

    const exported = createMockFile("content://mock/documents/picked%20(copy).pdf", {
      exists: true,
    });

    Picker.exportFile.mockResolvedValueOnce(exported).mockResolvedValueOnce(undefined);
    expect(await consumer.Picker.exportFile(file, exportOptions)).toBe(exported);
    expect(Picker.exportFile).toHaveBeenLastCalledWith(file, exportOptions);
    expect(await Picker.exportFile(file)).toBeUndefined();

    const photo = createMockFile("file:///mock/imports/IMG_0001.HEIC", { exists: true });
    const clip = createMockFile("file:///mock/imports/IMG_0002.MOV", { exists: true });
    const onImportStart = jest.fn();
    const mediaOptions = { kinds: ["image"], onImportStart, signal: controller.signal };
    Picker.pickMediaFile.mockResolvedValueOnce(photo).mockResolvedValueOnce(undefined);
    expect(await consumer.Picker.pickMediaFile(mediaOptions)).toBe(photo);
    expect(Picker.pickMediaFile).toHaveBeenLastCalledWith(mediaOptions);
    expect(await Picker.pickMediaFile()).toBeUndefined();

    const mediaFilesOptions = { ...mediaOptions, kinds: ["image", "video"], limit: 2 };
    Picker.pickMediaFiles.mockResolvedValueOnce([photo, clip]).mockResolvedValueOnce([]);
    expect(await consumer.Picker.pickMediaFiles(mediaFilesOptions)).toEqual([photo, clip]);
    expect(Picker.pickMediaFiles).toHaveBeenLastCalledWith(mediaFilesOptions);
    expect(await Picker.pickMediaFiles()).toEqual([]);
    expect(onImportStart).not.toHaveBeenCalled();
  });

  test("supports an explicitly configured async persist, restore, and forget workflow", async () => {
    const file = createMockFile("file:///mock/documents/saved.txt", { exists: true });
    const directory = createMockDirectory("file:///mock/documents/saved/", { exists: true });
    const directoryToken = "nfm-picker:2:ios:b12bc345-6789-4abc-8def-0123456789ab";
    Picker.persist.mockResolvedValueOnce(token).mockResolvedValueOnce(directoryToken);
    Picker.restore.mockResolvedValueOnce(file).mockResolvedValueOnce(directory);
    Picker.forget.mockResolvedValue(undefined);

    const savedFile = await consumer.Picker.persist(file);
    const savedDirectory = await consumer.Picker.persist(directory);
    expect(savedFile).toBe(token);
    expect(savedDirectory).toBe(directoryToken);
    expect(Picker.persist).toHaveBeenNthCalledWith(1, file);
    expect(Picker.persist).toHaveBeenNthCalledWith(2, directory);
    expect(await consumer.Picker.restore(savedFile)).toBe(file);
    expect(await consumer.Picker.restore(savedDirectory)).toBe(directory);
    expect(Picker.restore).toHaveBeenNthCalledWith(1, savedFile);
    expect(Picker.restore).toHaveBeenNthCalledWith(2, savedDirectory);
    expect(await consumer.Picker.forget(savedFile)).toBeUndefined();
    expect(await consumer.Picker.forget(savedDirectory)).toBeUndefined();
    expect(Picker.forget).toHaveBeenNthCalledWith(1, savedFile);
    expect(Picker.forget).toHaveBeenNthCalledWith(2, savedDirectory);
  });

  test("preserves configured cancellation and saved-access errors for consumer catch paths", async () => {
    const file = createMockFile("file:///mock/documents/saved.txt");

    for (const { method, args, code } of [
      { method: "pickFile", args: [], code: "cancelled" },
      { method: "pickFiles", args: [], code: "invalidArgument" },
      { method: "pickDirectory", args: [], code: "cancelled" },
      { method: "exportFile", args: [file], code: "notFound" },
      { method: "pickMediaFile", args: [], code: "ioError" },
      { method: "pickMediaFiles", args: [], code: "cancelled" },
      { method: "persist", args: [file], code: "permissionDenied" },
      { method: "listRegistrations", args: [], code: "ioError" },
      { method: "restore", args: [token], code: "notFound" },
      { method: "forget", args: [token], code: "ioError" },
    ]) {
      const error = new FileSystemError(code, "configured picker failure");
      Picker[method].mockRejectedValueOnce(error);
      await expect(consumer.Picker[method](...args)).rejects.toBe(error);
    }
  });

  test("keeps configurations independent and restores strict defaults when a root is rebuilt", async () => {
    const first = createMockPicker();
    const second = createMockPicker();
    const file = createMockFile("file:///mock/documents/saved.txt");
    first.persist.mockResolvedValue(token);
    first.forget.mockResolvedValue(undefined);
    expect(await first.persist(file)).toBe(token);
    expect(await first.forget(token)).toBeUndefined();
    await expect(first.restore(token)).rejects.toThrow("Picker.restore is not configured");
    await expect(first.listRegistrations()).rejects.toThrow(
      "Picker.listRegistrations is not configured",
    );
    first.listRegistrations.mockResolvedValue([{ token, basename: undefined, isDirectory: false }]);
    expect(await first.listRegistrations()).toEqual([
      { token, basename: undefined, isDirectory: false },
    ]);
    await expect(second.listRegistrations()).rejects.toThrow(
      "Picker.listRegistrations is not configured",
    );
    await expect(second.persist(file)).rejects.toThrow("Picker.persist is not configured");
    await expect(second.forget(token)).rejects.toThrow("Picker.forget is not configured");

    const retainedRoot = consumer.Picker;
    Picker.forget.mockResolvedValue(undefined);
    Object.assign(Picker, createMockPicker());
    expect(consumer.Picker).toBe(retainedRoot);
    const result = retainedRoot.forget(token);
    expect(result).toBeInstanceOf(Promise);
    await expect(result).rejects.toThrow("Picker.forget is not configured");
  });
});

test("publish mock resolves an independent File under the source basename", async () => {
  const source = createMockFile("file:///mock/cache/report.txt");
  const copy = await FileSystem.publish(source);
  expect(copy.uri).toBe("file:///mock/documents/report.txt");
  expect(copy.basename).toBe("report.txt");
  expect(copy).not.toBe(source);
});

test("publish mock honours the requested name and folder", async () => {
  const file = createMockFile("file:///mock/cache/source.txt");
  const copy = await FileSystem.publish(file, { name: "Report.txt", folder: "Reports" });
  expect(copy.uri).toBe("file:///mock/documents/Reports/Report.txt");
});

test("publish mock rejects an already aborted signal as cancelled", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    FileSystem.publish(createMockFile("file:///source.txt"), { signal: controller.signal }),
  ).rejects.toMatchObject({ code: "cancelled" });
});

test("hash mock rejects a pre-aborted signal", async () => {
  const controller = new AbortController();
  controller.abort();
  const file = createMockFile("file:///hash.txt");
  await expect(file.hash("sha256", { signal: controller.signal })).rejects.toMatchObject({
    code: "cancelled",
  });
});

test("hash mock accepts onProgress and never calls it", async () => {
  const onProgress = jest.fn();
  const file = createMockFile("file:///hash.txt");
  await expect(file.hash("sha256", { onProgress })).rejects.toThrow("File.hash is not configured");
  const controller = new AbortController();
  controller.abort();
  await expect(
    file.hash("sha256", { signal: controller.signal, onProgress }),
  ).rejects.toMatchObject({ code: "cancelled" });
  file.hash.mockResolvedValue("abc");
  expect(await file.hash("sha256", { onProgress })).toBe("abc");
  expect(onProgress).not.toHaveBeenCalled();
});

test("copy mock rejects a pre-aborted signal", async () => {
  const source = createMockFile("file:///source");
  const destination = createMockFile("file:///destination");
  const controller = new AbortController();
  controller.abort();
  await expect(source.copy(destination, { signal: controller.signal })).rejects.toMatchObject({
    code: "cancelled",
  });
});

test("copy mock accepts onProgress and never calls it", async () => {
  const onProgress = jest.fn();
  const source = createMockFile("file:///source");
  const destination = createMockFile("file:///destination");
  await expect(source.copy(destination, { onProgress })).rejects.toThrow(
    "FileSystemEntry.copy is not configured",
  );
  const controller = new AbortController();
  controller.abort();
  await expect(
    source.copy(destination, { signal: controller.signal, onProgress }),
  ).rejects.toMatchObject({ code: "cancelled" });
  source.copy.mockResolvedValue(undefined);
  await source.copy(destination, { onProgress });
  expect(onProgress).not.toHaveBeenCalled();
});

test("move mock rejects a pre-aborted signal and accepts onProgress without calling it", async () => {
  const onProgress = jest.fn();
  const source = createMockFile("file:///source");
  const destination = createMockFile("file:///destination");
  await expect(source.move(destination, { onProgress })).rejects.toThrow(
    "FileSystemEntry.move is not configured",
  );
  const controller = new AbortController();
  controller.abort();
  await expect(
    source.move(destination, { signal: controller.signal, onProgress }),
  ).rejects.toMatchObject({ code: "cancelled" });
  source.move.mockResolvedValue(undefined);
  await source.move(destination, { onProgress });
  expect(onProgress).not.toHaveBeenCalled();
});

test.each(["getSize", "list", "listInfo"])(
  "directory %s mock rejects a pre-aborted signal",
  async (method) => {
    const directory = createMockDirectory("file:///mock/");
    const controller = new AbortController();
    controller.abort();
    await expect(directory[method]({ signal: controller.signal })).rejects.toMatchObject({
      code: "cancelled",
    });
    expect(directory.list).toHaveBeenCalledTimes(method === "list" ? 1 : 0);
  },
);
