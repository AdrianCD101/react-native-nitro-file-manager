import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection } from "../harnessSupport";
import { AUTHORITY, BACKING, pickGranted } from "./pickerHarnessSupport";

/**
 * AP-14 (failed restore keeps its registration) and AP-15 (live objects and
 * handles outlive forget) against a controlled provider: the example's own
 * `HarnessDocumentsProvider`, reached through a scripted persistable pick. This
 * is a sandbox subset: the provider is app-owned, so it does not prove genuine
 * external or cloud provider behaviour. Deleting and recreating a backing file
 * through `file://` stands in for the provider removing and re-adding a
 * document with the same path-shaped ID.
 */
const TREE_URI = `content://${AUTHORITY}/tree/root`;

function documentUri(relativePath: string): string {
  return `${TREE_URI}/document/${encodeURIComponent(`root/${relativePath}`)}`;
}

/** A tree rooted at a sub-directory of the provider, as a chooser would return it. */
function subTreeUri(relativePath: string): string {
  return `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${relativePath}`)}`;
}

async function pickGrantedDirectory(relativePath: string): Promise<Directory> {
  PickerTestHooks.scriptNextSelection([subTreeUri(relativePath)], true);
  const directory = await Picker.pickDirectory();

  if (directory === undefined) {
    throw new Error("expected a picked directory");
  }

  return directory;
}

describe("Picker registrations on a controlled provider (Android)", () => {
  let backing: Directory;
  const tokens: Array<string> = [];

  async function persist(entry: Parameters<typeof Picker.persist>[0]): Promise<string> {
    const token = await Picker.persist(entry);
    tokens.push(token);

    return token;
  }

  beforeAll(() => {
    backing = FileSystem.createDirectory(BACKING);
  });

  beforeEach(async () => {
    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
  });

  afterAll(async () => {
    for (const token of tokens.splice(0)) {
      await Picker.forget(token);
    }

    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("AP-14: removing the backing file gives notFound, recreating it restores with the same token", async () => {
    const source = backing.createFile("ap14-file.txt");
    await source.writeText("before removal");
    const picked = await pickGranted("ap14-file.txt");
    const token = await persist(picked);

    await source.remove();
    expect((await Picker.listRegistrations()).find((record) => record.token === token)).toEqual({
      token,
      basename: "ap14-file.txt",
      isDirectory: false,
    });
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");

    await source.writeText("after recreation");
    const restored = await Picker.restore(token);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(restored.uri).toBe(picked.uri);
    expect(await restored.text()).toBe("after recreation");
  });

  it("AP-14: a removed provider directory gives notFound and restores once recreated", async () => {
    const source = backing.createDirectory("ap14-dir");
    await source.createFile("inside.txt").writeText("inside");
    const picked = await pickGrantedDirectory("ap14-dir");
    const token = await persist(picked);

    await source.remove();
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");

    source.create();
    await source.createFile("again.txt").writeText("again");
    const restored = await Picker.restore(token);

    if (!restored.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    expect((await restored.list()).map((entry) => entry.basename)).toEqual(["again.txt"]);
  });

  it("AP-15: files, handles and created children keep working after forget", async () => {
    await backing.createFile("ap15-file.txt").writeText("holder");
    const original = await pickGranted("ap15-file.txt");
    const token = await persist(original);
    const restored = await Picker.restore(token);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    const uriCreated = FileSystem.createFile(documentUri("ap15-file.txt"));
    const handle = restored.open("readWrite");

    try {
      await Picker.forget(token);
      expect((await rejection(Picker.restore(token))).code).toBe("notFound");
      expect(await original.text()).toBe("holder");
      expect(await restored.text()).toBe("holder");
      expect(await uriCreated.text()).toBe("holder");
      expect(Array.from(new Uint8Array(handle.readBytes(6)))).toEqual([
        104, 111, 108, 100, 101, 114,
      ]);
      handle.writeBytes(new Uint8Array([33]).buffer);
      expect(await original.text()).toBe("holder!");
    } finally {
      handle.close();
    }
  });

  it("AP-15: directory holders (original, restored, listed, created, URI-created) survive forget", async () => {
    const dir = backing.createDirectory("ap15-dir");
    await dir.createFile("listed.txt").writeText("listed");
    const original = await pickGrantedDirectory("ap15-dir");
    const token = await persist(original);
    const restored = await Picker.restore(token);

    if (!restored.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    const listed = (await restored.list()).find((entry) => entry.basename === "listed.txt");

    if (listed === undefined || listed.isDirectory) {
      throw new Error("expected a listed File");
    }

    const created = restored.createFile("created.txt");
    await created.writeText("created");
    const uriCreated = FileSystem.createFile(documentUri("ap15-dir/listed.txt"));
    const readHandle = listed.open("read");
    const writeHandle = created.open("readWrite");

    try {
      await Picker.forget(token);
      expect((await rejection(Picker.restore(token))).code).toBe("notFound");
      expect((await original.list()).map((entry) => entry.basename)).toEqual([
        "created.txt",
        "listed.txt",
      ]);
      expect((await restored.list()).map((entry) => entry.basename).sort()).toEqual([
        "created.txt",
        "listed.txt",
      ]);
      expect(await listed.text()).toBe("listed");
      expect(await uriCreated.text()).toBe("listed");
      expect(Array.from(new Uint8Array(readHandle.readBytes(6)))).toEqual([
        108, 105, 115, 116, 101, 100,
      ]);
      // Advance past the existing bytes so the write appends.
      expect(writeHandle.readBytes(7).byteLength).toBe(7);
      writeHandle.writeBytes(new Uint8Array([33]).buffer);
      expect(await created.text()).toBe("created!");

      const afterForget = restored.createFile("after-forget.txt");
      await afterForget.writeText("after");
      expect(await afterForget.text()).toBe("after");
      expect((await original.list()).map((entry) => entry.basename)).toContain("after-forget.txt");
    } finally {
      readHandle.close();
      writeHandle.close();
    }
  });
});
