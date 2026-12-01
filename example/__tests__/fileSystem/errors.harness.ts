import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { File, FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory, FileSystemErrorCode } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";

async function capture<T>(operation: () => T | Promise<T>): Promise<FileSystemError> {
  try {
    await operation();
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("operation did not throw");
}

async function expectCode<T>(code: FileSystemErrorCode, operation: () => T | Promise<T>) {
  const error = await capture(operation);
  expect(error.code).toBe(code);
  expect(error.message).toMatch(new RegExp(`^${code}: .+`));
}

/**
 * One trigger per error code reachable through the public API on both platforms.
 * Every failure is a `FileSystemError` whose message is `"<code>: <message>"` and
 * whose `code` is the same category.
 */
describe("errors", () => {
  const base = setupCacheRoot("harness-errors");
  let root: Directory;
  let sequence = 0;

  const file = (name: string) => FileSystem.file(`${root.uri}${name}`);
  const directory = (name: string) => FileSystem.directory(`${root.uri}${name}/`);

  beforeEach(() => {
    root = FileSystem.directory(`${base.uri}${++sequence}/`);
    root.create();
  });

  afterEach(async () => {
    await root.remove({ idempotent: true });
  });

  // Sync failures

  it("notFound: creating a file whose parent is missing", async () => {
    await expectCode("notFound", () => file("missing/child.txt").create());
  });

  it("alreadyExists: creating an existing file", async () => {
    const target = file("a.txt");
    target.create();
    await expectCode("alreadyExists", () => target.create());
  });

  it("permissionDenied: creating inside the app bundle", async () => {
    const bundle = FileSystem.directory(FileSystem.bundleDirectory);
    await expectCode("permissionDenied", () => bundle.createFile("harness-bundle-probe.txt"));
  });

  it("notADirectory: creating a directory where a file exists", async () => {
    file("taken").create();
    await expectCode("notADirectory", () => directory("taken").create());
  });

  it("isADirectory: constructing a File for a directory", async () => {
    directory("folder").create();
    await expectCode("isADirectory", () => FileSystem.file(`${root.uri}folder`));
  });

  it("unsupportedScheme: a non-file URI", async () => {
    await expectCode("unsupportedScheme", () => FileSystem.file("https://example.com/a.txt"));
  });

  it("invalidPath: a malformed URI and an invalid child name", async () => {
    await expectCode("invalidPath", () => FileSystem.file(`${root.uri}a.txt?x=1`));
    await expectCode("invalidPath", () => root.createFile("a/b"));
  });

  // Rejected in JS on both platforms: the Android bridge would truncate the string at NUL.
  it("invalidPath: a URI or name containing NUL", async () => {
    await expectCode("invalidPath", () => FileSystem.file(`${root.uri}a\u0000.txt`));
    await expectCode("invalidPath", () => FileSystem.directory(`${root.uri}a\u0000/`));
    await expectCode("invalidPath", () => FileSystem.entry(`${root.uri}a\u0000`));
    await expectCode("invalidPath", () => root.createFile("a\u0000b"));
    await expectCode("invalidPath", () => root.createDirectory("a\u0000b"));
    const source = file("a.txt");
    await source.writeText("a");
    await expectCode("invalidPath", () => source.rename("a\u0000b"));
  });

  it("invalidArgument: a destination not created by this library", async () => {
    const source = file("a.txt");
    await source.writeText("a");
    // SAFETY: deliberately forge the File prototype without a native registration.
    // Used only as a copy destination expected to reject; no members are read or called on it.
    const foreign = Object.create(File.prototype) as File;
    await expectCode("invalidArgument", () => source.copy(foreign));
  });

  it("invalidArgument: a negative handle offset", async () => {
    const target = file("a.txt");
    target.create();
    const handle = target.open();

    try {
      await expectCode("invalidArgument", () => handle.seek(-1));
    } finally {
      handle.close();
    }
  });

  it("handleClosed: using a closed handle", async () => {
    const target = file("a.txt");
    target.create();
    const handle = target.open();
    handle.close();
    await expectCode("handleClosed", () => handle.getOffset());
  });

  // Async failures

  it("notFound: reading a missing file", async () => {
    await expectCode("notFound", () => file("missing.txt").text());
  });

  it("alreadyExists: copying over an existing file", async () => {
    const source = file("a.txt");
    await source.writeText("a");
    await file("b.txt").writeText("b");
    await expectCode("alreadyExists", () => source.copy(file("b.txt")));
  });

  it("permissionDenied: writing through a read-only handle", async () => {
    const target = file("a.txt");
    target.create();
    const handle = target.open("read");

    try {
      await expectCode("permissionDenied", () => handle.writeBytes(new ArrayBuffer(1)));
    } finally {
      handle.close();
    }
  });

  it("notADirectory: listing a file as a directory", async () => {
    file("taken").create();
    await expectCode("notADirectory", () => directory("taken").list());
  });

  it("isADirectory: copying a file onto a directory", async () => {
    const source = file("a.txt");
    await source.writeText("a");
    const asFile = file("folder");
    directory("folder").create();
    await expectCode("isADirectory", () => source.copy(asFile));
  });

  it("invalidArgument: bad base64 and a self copy", async () => {
    const source = file("a.txt");
    await source.writeText("a");
    await expectCode("invalidArgument", () => source.writeBase64("***"));
    await expectCode("invalidArgument", () => source.copy(file("a.txt")));
  });

  it("invalidPath: renaming to an invalid name", async () => {
    const source = file("a.txt");
    await source.writeText("a");
    await expectCode("invalidPath", () => source.rename("../escape"));
  });

  it("ioError: reading invalid UTF-8 as text", async () => {
    const target = file("a.txt");
    await target.writeBytes(new Uint8Array([0xff, 0xfe]).buffer);
    await expectCode("ioError", () => target.text());
  });

  it("directoryNotEmpty: a child appears while an overwriting move clears the destination folder", async () => {
    const source = directory("moved");
    source.create();
    await source.createFile("new.txt").writeText("new");
    const parent = directory("parent");
    parent.create();
    const target = parent.createDirectory("moved");
    await target.createFile("old-a.txt").writeText("old a");
    await target.createFile("old-b.txt").writeText("old b");

    // The removal lists the folder once; a child added after that is still there at rmdir.
    FileSystemTestHooks.holdNextMoveAt("during-destination-removal", 10_000);
    const moving = capture(() => source.move(parent, { overwrite: true }));

    try {
      await FileSystemTestHooks.awaitMoveHold("during-destination-removal", 5000);
      await target.createFile("late.txt").writeText("late");
    } finally {
      FileSystemTestHooks.releaseMoveHold("during-destination-removal");
    }

    const error = await moving;
    expect(error.code).toBe("directoryNotEmpty");
    expect(error.message).toMatch(/^directoryNotEmpty: .+/);
    expect(await FileSystem.file(`${source.uri}new.txt`).text()).toBe("new");
    expect(await FileSystem.file(`${target.uri}late.txt`).text()).toBe("late");
  });

  it("exposes the native message unchanged as the cause", async () => {
    const error = await capture(() => file("missing.txt").text());

    if (!(error instanceof FileSystemError)) {
      throw new Error("expected a FileSystemError");
    }

    const cause = error.cause;

    if (!(cause instanceof Error)) {
      throw new Error("expected the native cause to be an Error");
    }

    expect(cause.message).toMatch(/\bnotFound: /);
  });
});
