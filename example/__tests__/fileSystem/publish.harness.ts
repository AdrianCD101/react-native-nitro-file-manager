import { Platform } from "react-native";
import { describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import { CONTENT, supported } from "./publishHarnessSupport";

const NAME = "harness-publish-report.txt";

// The longest name Android keeps: 255 bytes less MediaStore's 20-byte pending prefix and the
// 4-byte ` (1)` it adds inside the pending name when a same-name publish is still pending.
const NAME_LIMIT = 231;

// Removes the folder a test published into: in Documents on iOS, in Downloads on Android. On API
// 29 an app without storage permission may stat its copies there but not list or remove a
// folder, and MediaStore has no call to remove one, so the empty folder stays.
const removePublishFolder = async (folder: string) => {
  if (Platform.OS === "android" && Platform.Version < 30) {
    return;
  }

  const parent =
    Platform.OS === "ios" ? FileSystem.documentDirectory : FileSystem.downloadDirectory;

  await FileSystem.createDirectory(`${parent}${folder}/`).remove({ idempotent: true });
};

describe("Publish copies", () => {
  const root = setupCacheRoot("harness-publish");

  it("reports publishing as supported on iOS and on Android API 29 and later", () => {
    expect(FileSystem.supportsPublish).toBe(supported);
  });

  it("copies bytes under the source name and preserves the source", async () => {
    const source = root.createFile(NAME);
    await source.writeText(CONTENT);

    // API 28 rejects unsupported without requesting legacy storage permission; OS proof lives in QA.
    if (!supported) {
      await expect(FileSystem.publish(source)).rejects.toMatchObject({ code: "unsupported" });

      return;
    }

    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source);
      expect(copy.exists).toBe(true);
      expect(copy.basename).toBe(NAME);
      expect(await copy.text()).toBe(CONTENT);
      expect(copy.uri).not.toBe(source.uri);
      expect(await source.text()).toBe(CONTENT);

      if (Platform.OS === "android") {
        expect(copy.uri.startsWith("content://")).toBe(true);
      } else {
        expect(copy.parentUri).toBe(FileSystem.documentDirectory);
      }
    } finally {
      await copy?.remove({ idempotent: true });
    }
  });

  it("rejects a directory and a missing file before writing", async () => {
    // Deliberately call through the entry base type to exercise the native directory guard.
    const input = { file: root.createFile("directory-probe.txt") };
    Object.assign(input, { file: root });
    await expect(FileSystem.publish(input.file)).rejects.toMatchObject({ code: "isADirectory" });

    if (!supported) {
      return;
    }

    await expect(
      FileSystem.publish(FileSystem.createFile(`${root.uri}missing.txt`)),
    ).rejects.toMatchObject({ code: "notFound" });
  });

  it("honours name and folder and uses matching suffixes for three copies", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("clash-source.txt");
    await source.writeText(CONTENT);
    const copies: Array<File> = [];
    const folder = "harness-publish-folder";

    try {
      for (let index = 0; index < 3; index += 1) {
        const copy = await FileSystem.publish(source, { name: "report.txt", folder });
        copies.push(copy);
        expect(copy.basename).toBe(index === 0 ? "report.txt" : `report (${index}).txt`);
        expect(await copy.text()).toBe(CONTENT);

        if (Platform.OS === "ios") {
          expect(copy.parentUri).toBe(`${FileSystem.documentDirectory}${folder}/`);
        }
      }
    } finally {
      for (const copy of copies) {
        await copy.remove({ idempotent: true });
      }

      await removePublishFolder(folder);
    }
  });

  it("publishes the same name at the root and in a folder without a suffix", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("placed-source.txt");
    await source.writeText(CONTENT);
    const name = "harness-publish-placed.txt";
    const folder = "harness-publish-placed";
    const copies: Array<File> = [];

    try {
      // Had the folder been ignored, the second copy would clash with the first.
      for (const options of [{ name }, { name, folder }]) {
        const copy = await FileSystem.publish(source, options);
        copies.push(copy);
        expect(copy.basename).toBe(name);
        expect(await copy.text()).toBe(CONTENT);
      }
    } finally {
      for (const copy of copies) {
        await copy.remove({ idempotent: true });
      }

      await removePublishFolder(folder);
    }
  });

  it("keeps the given name and reports its type without changing the bytes", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("invoice-source.txt");
    await source.writeText(CONTENT);

    // MediaStore would end a text/plain row's name in .txt (ADR 0015 keeps the given name).
    // Android inserts application/octet-stream, which MediaStore leaves alone; its scan at the
    // reveal then sets the type from the extension. iOS infers the type from the extension. A name
    // with no extension, or one neither platform knows, has no type on iOS.
    for (const { name, type } of [
      { name: "Invoice", type: Platform.OS === "android" ? "application/octet-stream" : undefined },
      { name: "Invoice.pdf", type: "application/pdf" },
      {
        name: "Invoice.zzz",
        type: Platform.OS === "android" ? "application/octet-stream" : undefined,
      },
    ]) {
      let copy: File | undefined;

      try {
        copy = await FileSystem.publish(source, { name });
        expect(copy.basename).toBe(name);
        expect(await copy.text()).toBe(CONTENT);
        expect(copy.type).toBe(type);
      } finally {
        await copy?.remove({ idempotent: true });
      }
    }
  });

  it("gives a name at the 231-byte limit matching suffixes on three copies", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("long-clash-source.txt");
    await source.writeText(CONTENT);
    const stem = "a".repeat(NAME_LIMIT - 4);
    const name = `${stem}.txt`;
    const expected = [name, `${stem} (1).txt`, `${stem} (2).txt`];
    const copies: Array<File> = [];

    try {
      for (const basename of expected) {
        const copy = await FileSystem.publish(source, { name });
        copies.push(copy);
        expect(copy.basename).toBe(basename);
        expect(await copy.text()).toBe(CONTENT);
      }
    } finally {
      for (const copy of copies) {
        await copy.remove({ idempotent: true });
      }
    }
  });

  it("resolves concurrent publishes of a name at the 231-byte limit with distinct suffixes", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("long-concurrent-source.txt");
    await source.writeText(CONTENT);
    const stem = "c".repeat(NAME_LIMIT - 4);
    const name = `${stem}.txt`;
    const copies: Array<File> = [];

    FileSystemTestHooks.holdNextPublish(10_000);

    const pending = FileSystem.publish(source, { name }).then((copy) => {
      copies.push(copy);

      return copy;
    });

    try {
      await FileSystemTestHooks.awaitPublishHold(2000);
      copies.push(await FileSystem.publish(source, { name }));

      FileSystemTestHooks.releasePublishHold();
      await pending;

      expect(copies.map((copy) => copy.basename).sort()).toEqual([`${stem} (1).txt`, name]);

      for (const copy of copies) {
        expect(await copy.text()).toBe(CONTENT);
      }
    } finally {
      FileSystemTestHooks.releasePublishHold();

      try {
        await pending;
      } finally {
        for (const copy of copies) {
          await copy.remove({ idempotent: true });
        }
      }
    }
  });

  it("publishes a multibyte name of exactly 231 UTF-8 bytes unchanged", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("multibyte-limit-source.txt");
    await source.writeText(CONTENT);
    // 75 three-byte euro signs, one two-byte pound sign and ".txt": 231 bytes in 80 UTF-16 units.
    // Neither sign has a canonical decomposition, so iOS returns the name in the form given.
    const name = `${"\u20ac".repeat(75)}\u00a3.txt`;
    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source, { name });
      expect(copy.basename).toBe(name);
      expect(await copy.text()).toBe(CONTENT);
    } finally {
      await copy?.remove({ idempotent: true });
    }
  });

  it("rejects a name over 231 bytes and a folder over 255 bytes, naming the limit", async () => {
    // Validation runs before the Android API check, so this holds on every API level.
    const source = root.createFile("over-limit-source.txt");
    await source.writeText(CONTENT);

    for (const name of [
      // One byte over, in ASCII and in two-byte characters (118 UTF-16 units).
      `${"x".repeat(NAME_LIMIT - 3)}.txt`,
      `${"\u00a3".repeat((NAME_LIMIT - 3) / 2)}.txt`,
      // 255 bytes: iOS used to keep it, and Android shortened it.
      `${"x".repeat(251)}.txt`,
    ]) {
      const publishing = FileSystem.publish(source, { name });
      await expect(publishing).rejects.toMatchObject({ code: "invalidPath" });
      await expect(publishing).rejects.toThrow(`${NAME_LIMIT} UTF-8 bytes`);
    }

    for (const folder of ["x".repeat(256), `${"\u00a3".repeat(127)}xx`]) {
      const publishing = FileSystem.publish(source, { folder });
      await expect(publishing).rejects.toMatchObject({ code: "invalidPath" });
      await expect(publishing).rejects.toThrow("255 UTF-8 bytes");
    }
  });

  it("publishes into a 255-byte folder unchanged", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("long-folder-source.txt");
    await source.writeText(CONTENT);
    const folder = `harness-publish-${"f".repeat(239)}`;
    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source, { folder });
      expect(copy.basename).toBe("long-folder-source.txt");
      expect(await copy.text()).toBe(CONTENT);

      if (Platform.OS === "ios") {
        expect(copy.parentUri).toBe(`${FileSystem.documentDirectory}${folder}/`);
      }
      // The row's content:// URI has no folder; the app can still stat its copy by path.
      else {
        expect(
          FileSystem.createFile(`${FileSystem.downloadDirectory}${folder}/long-folder-source.txt`)
            .exists,
        ).toBe(true);
      }
    } finally {
      await copy?.remove({ idempotent: true });
      await removePublishFolder(folder);
    }
  });

  it("resolves concurrent same-name publishes with distinct clash suffixes", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("concurrent-clash.txt");
    await source.writeText(CONTENT);

    const copies: Array<File> = [];

    FileSystemTestHooks.holdNextPublish(10_000);

    const pending = FileSystem.publish(source).then((copy) => {
      copies.push(copy);

      return copy;
    });

    try {
      await FileSystemTestHooks.awaitPublishHold(2000);
      copies.push(await FileSystem.publish(source));

      FileSystemTestHooks.releasePublishHold();
      await pending;

      expect(copies.map((copy) => copy.basename).sort()).toEqual([
        "concurrent-clash (1).txt",
        "concurrent-clash.txt",
      ]);

      for (const copy of copies) {
        expect(await copy.text()).toBe(CONTENT);
      }
    } finally {
      FileSystemTestHooks.releasePublishHold();

      try {
        await pending;
      } finally {
        for (const copy of copies) {
          await copy.remove({ idempotent: true });
        }
      }
    }
  });

  it("rejects invalid name and folder before creating a copy", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("invalid-options.txt");
    await source.writeText(CONTENT);

    for (const value of [
      "",
      "/",
      "a/b",
      "\\",
      "\0",
      ".",
      "..",
      "x".repeat(256),
      "\u00e9".repeat(128),
    ]) {
      for (const key of ["name", "folder"]) {
        await expect(FileSystem.publish(source, { [key]: value })).rejects.toMatchObject({
          code: "invalidPath",
        });
      }
    }

    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source);
      expect(copy.basename).toBe("invalid-options.txt");
    } finally {
      await copy?.remove({ idempotent: true });
    }
  });

  it("publishes bundled files on both platforms", async () => {
    if (!supported) {
      return;
    }

    const source = FileSystem.createFile(`${FileSystem.bundleDirectory}publish-fixture.txt`);
    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source);
      expect(await copy.text()).toBe("Bundled Publish fixture.\n");
      expect(await source.text()).toBe("Bundled Publish fixture.\n");
    } finally {
      await copy?.remove({ idempotent: true });
    }
  });

  it("mid-copy abort removes the partial destination before rejecting", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("held-abort.txt");
    await source.writeText(CONTENT.repeat(8000));
    const controller = new AbortController();
    FileSystemTestHooks.holdNextPublish(10_000);
    let accidental: File | undefined;

    const pending = FileSystem.publish(source, { signal: controller.signal }).then(
      (file) => {
        accidental = file;

        return { code: "unexpected-success" };
      },
      (cause: unknown) => cause,
    );

    try {
      await FileSystemTestHooks.awaitPublishHold(10_000);
      controller.abort();
      FileSystemTestHooks.releasePublishHold();
      expect(await pending).toMatchObject({ code: "cancelled" });
      await expect(FileSystemTestHooks.awaitPublishHold(100)).rejects.toThrow("invalidArgument");
      expect(await source.text()).toBe(CONTENT.repeat(8000));
      let copy: File | undefined;

      try {
        copy = await FileSystem.publish(source);
        expect(copy.basename).toBe("held-abort.txt");
      } finally {
        await copy?.remove({ idempotent: true });
      }
    } finally {
      FileSystemTestHooks.releasePublishHold();
      await pending;
      await accidental?.remove({ idempotent: true });
    }
  });

  it("hold timeout is ioError and leaves no copy", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("hold-timeout.txt");
    await source.writeText(CONTENT);
    FileSystemTestHooks.holdNextPublish(100);

    try {
      await expect(FileSystem.publish(source)).rejects.toMatchObject({ code: "ioError" });
      let copy: File | undefined;

      try {
        copy = await FileSystem.publish(source);
        expect(copy.basename).toBe("hold-timeout.txt");
      } finally {
        await copy?.remove({ idempotent: true });
      }
    } finally {
      FileSystemTestHooks.releasePublishHold();
    }
  });

  it("bounds arrival waiting without expiring an armed hold", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("delayed-hold.txt");
    await source.writeText(CONTENT);
    FileSystemTestHooks.holdNextPublish(100);

    let copy: File | undefined;

    try {
      await expect(FileSystemTestHooks.awaitPublishHold(200)).rejects.toThrow("ioError");

      // The arm has outlived its timeout, but the worker's deadline starts at parking.
      const pending = FileSystem.publish(source).then((file) => {
        copy = file;

        return file;
      });

      try {
        await FileSystemTestHooks.awaitPublishHold(10_000);
        FileSystemTestHooks.releasePublishHold();
        expect((await pending).basename).toBe("delayed-hold.txt");
      } finally {
        FileSystemTestHooks.releasePublishHold();
        await pending;
      }
    } finally {
      FileSystemTestHooks.releasePublishHold();
      await copy?.remove({ idempotent: true });
    }
  });

  it("arrival waiters leave the file workers free to reach the hold", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("parallel-waiters.txt");
    await source.writeText(CONTENT);
    FileSystemTestHooks.holdNextPublish(10_000);

    const arrivals = Promise.all(
      Array.from({ length: 8 }, () => FileSystemTestHooks.awaitPublishHold(2000)),
    );

    let copy: File | undefined;

    const pending = FileSystem.publish(source).then((file) => {
      copy = file;

      return file;
    });

    try {
      await arrivals;
      FileSystemTestHooks.releasePublishHold();
      expect((await pending).basename).toBe("parallel-waiters.txt");
    } finally {
      FileSystemTestHooks.releasePublishHold();
      await pending;
      await copy?.remove({ idempotent: true });
    }
  });
});
