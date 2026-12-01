import { Platform } from "react-native";
import { describe, it, expect, beforeAll, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";

import { rejection } from "../harnessSupport";
import { foreignDirectory } from "./pickerHarnessSupport";

/**
 * No chooser interaction: native validation and saved access to sandbox entries
 * only. Checks the JS layer decides are Jest tests (unit/wrappers.test.ts). These tests do not prove provider-grant ownership or
 * release. Real picker/provider scenarios are Argent e2e tests under .argent/e2e/.
 */
describe("Picker validation", () => {
  it("rejects a File as initialDirectory without presenting", async () => {
    const file = FileSystem.createFile(`${FileSystem.cacheDirectory}not-a-directory.txt`);
    // Exercise a JavaScript caller passing the wrong kind of library-created entry.
    // SAFETY: deliberately mistyped; the picker must reject the File put in initialDirectory.
    const options = JSON.parse("{}") as { initialDirectory: Directory };
    Object.assign(options, { initialDirectory: file });
    expect((await rejection(Picker.pickFile(options))).code).toBe("invalidArgument");
    expect((await rejection(Picker.pickFiles(options))).code).toBe("invalidArgument");
    expect((await rejection(Picker.pickDirectory(options))).code).toBe("invalidArgument");
  });
});

describe("Picker saved access in the sandbox", () => {
  const root = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-persist/`);
  const registrations = new Set<string>();
  let file: File;
  let directory: Directory;

  // Track even an unexpected success in a rejection test, so afterAll can forget it.
  function persist(entry: File | Directory): Promise<string> {
    // Keep the call outside an async helper so a synchronous throw still fails
    // the rejection tests instead of being converted by the test itself.
    return Picker.persist(entry).then((token) => {
      registrations.add(token);

      return token;
    });
  }

  beforeAll(async () => {
    if (root.exists) {
      await root.remove();
    }

    root.create();
    file = root.createFile("note.txt");
    await file.writeText("persisted");
    directory = root.createDirectory("nested");
  });

  afterAll(async () => {
    try {
      // Attempt every cleanup even if another forget fails. Already-forgotten IDs
      // are deliberately included to exercise the idempotent public cleanup API.
      const results = await Promise.allSettled(
        Array.from(registrations, async (token) => {
          await Picker.forget(token);
        }),
      );

      for (const result of results) {
        if (result.status === "rejected") {
          throw result.reason;
        }
      }
    } finally {
      await root.remove({ idempotent: true });
    }
  });

  it("round-trips file contents and a usable directory through async registrations", async () => {
    const fileToken = await persist(file);
    expect(fileToken).toMatch(
      new RegExp(
        `^nfm-picker:2:${Platform.OS}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`,
      ),
    );
    const restoredFile = await Picker.restore(fileToken);
    expect(restoredFile.isDirectory).toBe(false);
    expect(restoredFile.uri).toBe(file.uri);

    if (restoredFile.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restoredFile.text()).toBe("persisted");

    const directoryToken = await persist(directory);
    expect(directoryToken).not.toBe(fileToken);
    const restoredDirectory = await Picker.restore(directoryToken);
    expect(restoredDirectory.isDirectory).toBe(true);
    expect(restoredDirectory.uri).toBe(directory.uri);

    if (!restoredDirectory.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    const child = restoredDirectory.createFile("round-trip.txt");
    await child.writeText("restored directory");
    expect(await child.text()).toBe("restored directory");
    expect((await restoredDirectory.list()).map((entry) => entry.basename)).toEqual([
      "round-trip.txt",
    ]);
  });

  it("recovers a lost token from saved metadata and keeps independent registrations", async () => {
    const baseline = new Set((await Picker.listRegistrations()).map((record) => record.token));
    // Deliberately discard the app's token copies; recover them through the public API.
    await Picker.persist(file);
    await Picker.persist(file);
    await Picker.persist(directory);

    const recovered = (await Picker.listRegistrations()).filter(
      (record) => !baseline.has(record.token),
    );

    for (const record of recovered) {
      registrations.add(record.token);
    }

    expect(recovered).toHaveLength(3);
    expect(
      recovered.filter((record) => !record.isDirectory).map((record) => record.basename),
    ).toEqual(["note.txt", "note.txt"]);
    const savedDirectory = recovered.find((record) => record.isDirectory);
    expect(savedDirectory?.basename).toBe("nested");

    for (const record of recovered) {
      const restored = await Picker.restore(record.token);
      expect(restored.isDirectory).toBe(record.isDirectory);
      expect(restored.basename).toBe(record.basename);
    }

    const first = recovered[0];

    if (first === undefined) {
      throw new Error("expected a registration");
    }

    await Picker.forget(first.token);
    expect((await Picker.listRegistrations()).some((record) => record.token === first.token)).toBe(
      false,
    );
    expect(
      (await Picker.listRegistrations()).filter((record) => !baseline.has(record.token)),
    ).toHaveLength(2);
  });

  it("lists saved metadata after a source disappears without invalidating its registration", async () => {
    const missing = root.createFile("missing-registration.txt");
    await missing.writeText("temporary");
    const token = await persist(missing);
    await missing.remove();
    expect((await Picker.listRegistrations()).find((record) => record.token === token)).toEqual({
      token,
      basename: "missing-registration.txt",
      isDirectory: false,
    });
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect((await Picker.listRegistrations()).some((record) => record.token === token)).toBe(true);
    await Picker.forget(token);
  });

  it("creates independent registrations for the same file or directory", async () => {
    for (const entry of [file, directory]) {
      const first = await persist(entry);
      const second = await persist(entry);
      expect(second).not.toBe(first);

      await Picker.forget(first);
      expect((await rejection(Picker.restore(first))).code).toBe("notFound");
      const remaining = await Picker.restore(second);
      expect(remaining.uri).toBe(entry.uri);
      expect(remaining.isDirectory).toBe(entry.isDirectory);

      if (remaining.isDirectory) {
        const child = remaining.createFile("independent-token.txt");

        try {
          await child.writeText("second registration");
          expect(await child.text()).toBe("second registration");
          expect((await remaining.list()).map((listed) => listed.basename)).toContain(
            "independent-token.txt",
          );
        } finally {
          await child.remove({ idempotent: true });
        }
      } else {
        expect(await remaining.text()).toBe("persisted");
      }

      await Picker.forget(second);
      expect((await rejection(Picker.restore(second))).code).toBe("notFound");
    }
  });

  it("forgets idempotently without deleting the source", async () => {
    const token = await persist(file);
    const forgetting = Picker.forget(token);
    expect(forgetting).toBeInstanceOf(Promise);
    expect(await forgetting).toBeUndefined();
    expect(await Picker.forget(token)).toBeUndefined();
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect(await file.text()).toBe("persisted");
  });

  it("keeps original and restored directories, listed children, and open handles usable after forget", async () => {
    const original = root.createDirectory("live-access");
    const originalChild = original.createFile("live.txt");
    await originalChild.writeText("live");
    const token = await persist(original);
    const restored = await Picker.restore(token);

    if (!restored.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    const child = (await restored.list()).find((entry) => entry.basename === "live.txt");

    if (child === undefined || child.isDirectory) {
      throw new Error("expected a listed File");
    }

    const handle = child.open("readWrite");

    try {
      await Picker.forget(token);
      expect((await rejection(Picker.restore(token))).code).toBe("notFound");
      expect((await original.list()).map((entry) => entry.basename)).toEqual(["live.txt"]);
      expect((await restored.list()).map((entry) => entry.basename)).toEqual(["live.txt"]);
      expect(await child.text()).toBe("live");
      expect(Array.from(new Uint8Array(handle.readBytes(4)))).toEqual([108, 105, 118, 101]);
      handle.writeBytes(new Uint8Array([33]).buffer);
      expect(await originalChild.text()).toBe("live!");
      expect(await child.text()).toBe("live!");

      const createdAfterForget = restored.createFile("after-forget.txt");
      await createdAfterForget.writeText("still usable");
      expect(await createdAfterForget.text()).toBe("still usable");
    } finally {
      handle.close();
    }
  });

  it("AP-15: file holders, created and URI-created objects survive forget", async () => {
    const holderDirectory = root.createDirectory("holder-matrix");
    const original = holderDirectory.createFile("held.txt");
    await original.writeText("held bytes");
    const token = await persist(holderDirectory);
    const restored = await Picker.restore(token);

    if (!restored.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    const created = restored.createFile("created.txt");
    await created.writeText("created");
    const byUri = FileSystem.createFile(original.uri);
    const readHandle = original.open("read");
    const writeHandle = created.open("readWrite");

    try {
      await Picker.forget(token);
      expect((await rejection(Picker.restore(token))).code).toBe("notFound");
      expect(await byUri.text()).toBe("held bytes");
      expect(Array.from(new Uint8Array(readHandle.readBytes(4)))).toEqual([104, 101, 108, 100]);
      expect(writeHandle.readBytes(7).byteLength).toBe(7);
      writeHandle.writeBytes(new Uint8Array([33]).buffer);
      expect(await created.text()).toBe("created!");
      expect((await restored.list()).map((entry) => entry.basename).sort()).toEqual([
        "created.txt",
        "held.txt",
      ]);

      const afterForget = restored.createFile("later.txt");
      await afterForget.writeText("later");
      expect(await afterForget.text()).toBe("later");
    } finally {
      readHandle.close();
      writeHandle.close();
    }
  });

  it("retains a registration after failed restore so the recreated source can be restored", async () => {
    const source = root.createFile("recreated.txt");
    await source.writeText("before removal");
    const token = await persist(source);
    await source.remove();
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");

    await source.writeText("after recreation");
    const restored = await Picker.restore(token);
    expect(restored.uri).toBe(source.uri);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("after recreation");
  });

  it("AP-12: token validation and unknown IDs leave an unrelated registration unchanged", async () => {
    const bystander = await persist(file);
    const id = "b12bc345-6789-4abc-8def-0123456789ab";
    const unknown = `nfm-picker:2:${Platform.OS}:${id}`;

    for (const invalid of ["", "not a token", `nfm-picker:2:${Platform.OS}:${id.toUpperCase()}`]) {
      expect((await rejection(Picker.restore(invalid))).code).toBe("invalidArgument");
      expect((await rejection(Picker.forget(invalid))).code).toBe("invalidArgument");
    }

    expect((await rejection(Picker.restore(unknown))).code).toBe("notFound");
    expect(await Picker.forget(unknown)).toBeUndefined();

    const restored = await Picker.restore(bystander);
    expect(restored.uri).toBe(file.uri);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("persisted");
  });

  it("rejects persist of missing sandbox files and directories", async () => {
    const missingFile = FileSystem.createFile(`${root.uri}missing.txt`);
    const missingDirectory = FileSystem.createDirectory(`${root.uri}missing/`);
    expect((await rejection(persist(missingFile))).code).toBe("notFound");
    expect((await rejection(persist(missingDirectory))).code).toBe("notFound");
    expect(missingFile.exists).toBe(false);
    expect(missingDirectory.exists).toBe(false);
  });

  it("S6: rejects persist of a wrong-kind sandbox entry and commits nothing", async () => {
    // The library refuses to construct a Directory at an existing file path, so the
    // wrong kind is made by swapping what lives at the path after the object exists.
    const swappedDirectory = root.createDirectory("kind-was-directory");
    await swappedDirectory.remove();
    await FileSystem.createFile(`${root.uri}kind-was-directory`).writeText("now a file");

    const swappedFile = root.createFile("kind-was-file");
    await swappedFile.writeText("was a file");
    await swappedFile.remove();
    FileSystem.createDirectory(`${root.uri}kind-was-file/`).create();

    try {
      const dirError = await rejection(persist(swappedDirectory));
      const fileError = await rejection(persist(swappedFile));
      expect(dirError.code).toBe("notADirectory");
      expect(fileError.code).toBe("isADirectory");
    } finally {
      await FileSystem.createFile(`${root.uri}kind-was-directory`).remove({ idempotent: true });
      await FileSystem.createDirectory(`${root.uri}kind-was-file/`).remove({ idempotent: true });
    }
  });

  it("rejects persist of a foreign entry asynchronously", async () => {
    expect((await rejection(persist(foreignDirectory()))).code).toBe("invalidArgument");
  });
});

describe("Picker registration token validation", () => {
  const id = "a12bc345-6789-4abc-8def-0123456789ab";
  const platform = Platform.OS;
  const foreignPlatform = platform === "ios" ? "android" : "ios";

  it("rejects malformed, legacy, wrong-version, and foreign-platform IDs asynchronously", async () => {
    const invalid = [
      "",
      "not a token",
      "eyJ2IjoxfQ==", // Legacy base64 payload, not a registration ID.
      "nfm-picker:2",
      `nfm-picker:2:${platform}:`,
      `nfm-picker:2:${platform}:not-a-uuid`,
      `nfm-picker:2:${platform}:${id.toUpperCase()}`,
      `nfm-picker:2:${platform}:${id.replaceAll("-", "")}`,
      `nfm-picker:2:${platform}:${id}:extra`,
      ` nfm-picker:2:${platform}:${id}`,
      `nfm-picker:2:${platform}:${id} `,
      `nfm-picker:1:${platform}:${id}`,
      `nfm-picker:3:${platform}:${id}`,
      `nfm-picker:2:web:${id}`,
      `nfm-picker:2:${foreignPlatform}:${id}`,
    ];

    for (const token of invalid) {
      expect((await rejection(Picker.restore(token))).code).toBe("invalidArgument");
      expect((await rejection(Picker.forget(token))).code).toBe("invalidArgument");
    }
  });

  it("treats a validly formed unknown ID as notFound on restore and a no-op on forget", async () => {
    const token = `nfm-picker:2:${platform}:${id}`;
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect(await Picker.forget(token)).toBeUndefined();
    expect(await Picker.forget(token)).toBeUndefined();
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
  });
});
