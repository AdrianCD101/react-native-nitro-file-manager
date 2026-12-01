import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { pickGranted } from "./pickerHarnessSupport";

/**
 * Durable SAF grant ownership (manual cases S5, S6 grant half, and the
 * acquisition half of L3) through the picker test hooks. The chooser is bypassed
 * with a scripted, persistable selection from the example's own
 * `HarnessDocumentsProvider`, which lets the app grant itself the same
 * persistable permission a real chooser result would carry. Balanced release
 * needs every live holder gone, which JS garbage collection cannot promise, so
 * the release half of L3 stays manual.
 */
const AUTHORITY = "com.nitrofilemanagerexample.documents";

const TREE_URI = `content://${AUTHORITY}/tree/root`;

const BACKING = `${FileSystem.cacheDirectory}harness-saf/`;

function subTreeUri(relativePath: string): string {
  return `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${relativePath}`)}`;
}

function documentUri(relativePath: string): string {
  return `${TREE_URI}/document/${encodeURIComponent(`root/${relativePath}`)}`;
}

/** The bare `document/<id>` spelling a single-document chooser result carries. */
function bareDocumentUri(relativePath: string): string {
  return `content://${AUTHORITY}/document/${encodeURIComponent(`root/${relativePath}`)}`;
}

describe("Picker durable grants (Android)", () => {
  const tokens: Array<string> = [];

  // Registered before the backing, so these hooks run before it is removed.
  afterAll(async () => {
    for (const token of tokens.splice(0)) {
      try {
        await Picker.forget(token);
      } catch {
        // Already forgotten by the test.
      }
    }

    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
  });

  const backing = setupCacheRoot("harness-saf");

  async function persist(entry: Parameters<typeof Picker.persist>[0]): Promise<string> {
    const token = await Picker.persist(entry);
    tokens.push(token);

    return token;
  }

  beforeAll(async () => {
    await backing.createFile("granted.txt").writeText("granted\n");
  });

  beforeEach(() => {
    PickerTestHooks.revokeGrant(TREE_URI);
    PickerTestHooks.reset();
  });

  it("S6 grant half: persist without a persistable grant rejects and takes nothing", async () => {
    const entry = FileSystem.createFile(documentUri("granted.txt"));
    expect(entry.exists).toBe(true);
    expect((await rejection(Picker.persist(entry))).code).toBe("permissionDenied");
    expect(PickerTestHooks.grantsAcquired).toBe(0);
  });

  it("L3 acquisition half: two registrations share one grant and forgetting one keeps it", async () => {
    const file = await pickGranted("granted.txt");
    const first = await persist(file);
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    const second = await persist(file);
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(first).not.toBe(second);

    await Picker.forget(first);
    expect((await rejection(Picker.restore(first))).code).toBe("notFound");
    const restored = await Picker.restore(second);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("granted\n");
    expect(PickerTestHooks.grantsReleased).toBe(0);
    expect(await file.text()).toBe("granted\n");
  });

  it("S5: a revoked grant rejects restore without invalidating the registration", async () => {
    const file = await pickGranted("granted.txt");
    const token = await persist(file);
    expect(PickerTestHooks.grantsAcquired).toBe(1);

    PickerTestHooks.revokeGrant(TREE_URI);
    const listed = (await Picker.listRegistrations()).find((record) => record.token === token);
    expect(listed).toEqual({ token, basename: "granted.txt", isDirectory: false });
    expect((await rejection(Picker.restore(token))).code).toBe("permissionDenied");
    expect((await Picker.listRegistrations()).find((record) => record.token === token)).toEqual(
      listed,
    );

    // The provider grants the same identity again: the old token works without repersisting.
    const again = await pickGranted("granted.txt");
    await persist(again);
    expect(PickerTestHooks.grantsAcquired).toBe(2);
    const restored = await Picker.restore(token);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("granted\n");
  });

  it("AP-14: a document deleted through its provider restores as notFound although the delete revoked its grant", async () => {
    const source = FileSystem.createFile(`${BACKING}deleted.txt`);
    await source.writeText("deleted\n");
    const uri = bareDocumentUri("deleted.txt");
    PickerTestHooks.scriptNextSelection([uri], true);
    const file = await Picker.pickFile({ mode: "open" });

    if (file === undefined) {
      throw new Error("expected a picked file");
    }

    const token = await persist(file);
    expect(PickerTestHooks.hasPersistedGrant(uri)).toBe(true);

    // Deleting through the provider revokes the document's grants, as ExternalStorageProvider does.
    await file.remove();
    expect(PickerTestHooks.hasPersistedGrant(uri)).toBe(false);
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect(await PickerTestHooks.listRegistrations()).toContain(token);

    // Recreated with the same ID, the document exists but its grant is gone: that is revoked access.
    await source.writeText("recreated\n");
    expect((await rejection(Picker.restore(token))).code).toBe("permissionDenied");
    expect(await PickerTestHooks.listRegistrations()).toContain(token);
  });

  it("AP-14: a picked tree deleted through its provider restores as notFound although the delete revoked its grant", async () => {
    await backing.createDirectory("deleted-dir").createFile("inside.txt").writeText("inside\n");
    const uri = subTreeUri("deleted-dir");
    PickerTestHooks.scriptNextSelection([uri], true);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    const token = await persist(picked);
    expect(PickerTestHooks.hasPersistedGrant(uri)).toBe(true);

    await picked.remove();
    expect(PickerTestHooks.hasPersistedGrant(uri)).toBe(false);
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
    expect(await PickerTestHooks.listRegistrations()).toContain(token);
  });

  it("AP-13: one persistable file pick persisted twice keeps independent tokens over one grant", async () => {
    const file = await pickGranted("granted.txt");
    const first = await persist(file);
    const second = await persist(file);
    expect(first).not.toBe(second);
    expect(PickerTestHooks.grantsAcquired).toBe(1);

    await Picker.forget(first);
    expect(await Picker.forget(first)).toBeUndefined();
    expect((await rejection(Picker.restore(first))).code).toBe("notFound");
    // The grant is still held for the second token.
    expect(PickerTestHooks.grantsReleased).toBe(0);
    const restored = await Picker.restore(second);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("granted\n");
    expect(await Picker.restore(second)).toBeDefined();
    await Picker.forget(second);
    expect(await Picker.forget(second)).toBeUndefined();
    expect((await rejection(Picker.restore(second))).code).toBe("notFound");
    // The source itself is untouched by forgetting.
    expect(await FileSystem.createFile(`${BACKING}granted.txt`).text()).toBe("granted\n");
  });

  it("AP-13: one persistable directory pick persisted twice keeps independent tokens over one grant", async () => {
    await backing.createDirectory("shared-dir").createFile("inside.txt").writeText("inside\n");
    PickerTestHooks.scriptNextSelection([subTreeUri("shared-dir")], true);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error("expected a picked directory");
    }

    const first = await persist(picked);
    const second = await persist(picked);
    expect(first).not.toBe(second);
    expect(PickerTestHooks.grantsAcquired).toBe(1);

    await Picker.forget(first);
    expect(await Picker.forget(first)).toBeUndefined();
    expect((await rejection(Picker.restore(first))).code).toBe("notFound");
    expect(PickerTestHooks.grantsReleased).toBe(0);
    const restored = await Picker.restore(second);

    if (!restored.isDirectory) {
      throw new Error("expected a restored Directory");
    }

    expect((await restored.list()).map((entry) => entry.basename)).toEqual(["inside.txt"]);
    await Picker.forget(second);
    expect((await rejection(Picker.restore(second))).code).toBe("notFound");
  });

  it("AP-13: forgetting one of two registrations from separate picks of the same source leaves the other usable", async () => {
    const one = await pickGranted("granted.txt");
    const two = await pickGranted("granted.txt");
    const first = await persist(one);
    const second = await persist(two);
    expect(first).not.toBe(second);

    await Picker.forget(first);
    const restored = await Picker.restore(second);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("granted\n");
    expect((await rejection(Picker.restore(first))).code).toBe("notFound");
  });
});
