import { describe, it, expect, beforeAll, beforeEach, afterAll } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { BACKING, discard, names, sourceUri, expectNothingPublished } from "./pickerHarnessSupport";
import { stagingEmpty } from "./pickerHoldSupport";

/**
 * One-shot faults for the two places the picker writes state. C6 (non-crash): an import
 * failure whose staging cleanup also fails keeps the import error, leaves the staging
 * identifiable on disk, and a later import sweeps it and succeeds. S8: `persist` returns a
 * token only after a durable commit, so a commit that fails, or is interrupted before the
 * atomic rename, returns no token and leaves the previous generation readable. Every fault
 * is a one-shot arm that `reset()` clears. Sources stay ASCII only.
 */
describe("Picker import cleanup failure (C6)", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;

  beforeAll(() => {
    backing = FileSystem.createDirectory(BACKING);
    staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);
    published = FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory);
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("first.txt").writeText("first source\n");
    await backing.createFile("second.txt").writeText("second source, longer bytes\n");
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("starts disarmed and zeroed, arms once and clears on reset", () => {
    expect(PickerTestHooks.importCleanupFailureArmed).toBe(false);
    expect(PickerTestHooks.importCleanupAttempts).toBe(0);
    expect(PickerTestHooks.importCleanupFailures).toBe(0);
    PickerTestHooks.failNextImportCleanup();
    expect(PickerTestHooks.importCleanupFailureArmed).toBe(true);
    PickerTestHooks.reset();
    expect(PickerTestHooks.importCleanupFailureArmed).toBe(false);
  });

  it("positive control: an ordinary failed import counts one clean cleanup and leaves no staging", async () => {
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.failImportWrite(2);
    expect((await rejection(Picker.pickFiles())).code).toBe("ioError");

    // Cleanup finished before the error was reported (ADR 0021).
    expect(PickerTestHooks.importCleanupAttempts).toBe(1);
    expect(PickerTestHooks.importCleanupFailures).toBe(0);
    expect(await names(staging)).toEqual([]);
  });

  it("C6: a failing cleanup keeps the import error, leaves identifiable staging and a retry succeeds", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt"), sourceUri("second.txt")], false);
    PickerTestHooks.failImportWrite(2);
    PickerTestHooks.failNextImportCleanup();

    const error = await rejection(Picker.pickFiles());
    // The import error is primary: cleanup diagnostics never replace it.
    expect(error.code).toBe("ioError");
    expect(error.message.toLowerCase()).toContain("space");

    // The failed cleanup was attempted before the error was reported.
    expect(PickerTestHooks.importCleanupAttempts).toBe(1);
    expect(PickerTestHooks.importCleanupFailures).toBe(1);
    expect(PickerTestHooks.importCleanupFailureArmed).toBe(false);
    // Abandoned staging stays on disk, named as a request, and nothing was published.
    const abandoned = await names(staging);
    expect(abandoned.length).toBe(1);
    await expectNothingPublished(published, publishedBefore);
    expect(await FileSystem.createFile(`${BACKING}first.txt`).text()).toBe("first source\n");

    // The next import sweeps the abandoned staging, then succeeds.
    PickerTestHooks.scriptNextSelection([sourceUri("second.txt")], false);
    const file = await Picker.pickFile();

    if (file === undefined) {
      throw new Error("expected the retried import");
    }

    try {
      expect(await file.text()).toBe("second source, longer bytes\n");
      await stagingEmpty(staging);
      expect(await names(staging)).toEqual([]);
      // The retry needed no cleanup of its own.
      expect(PickerTestHooks.importCleanupAttempts).toBe(1);
    } finally {
      await discard(file);
    }
  });
});

describe("Picker registry commit faults (S8)", () => {
  const registrations = new Set<string>();

  // Registered before the root, so the reset and the forgets run before the root is removed.
  afterAll(async () => {
    PickerTestHooks.reset();
    await Promise.allSettled(Array.from(registrations, (token) => Picker.forget(token)));
  });

  const root = setupCacheRoot("harness-registry-faults");
  let file: File;
  let other: File;

  function persist(entry: File): Promise<string> {
    return Picker.persist(entry).then((token) => {
      registrations.add(token);

      return token;
    });
  }

  beforeAll(async () => {
    file = root.createFile("note.txt");
    await file.writeText("persisted note\n");
    other = root.createFile("other.txt");
    await other.writeText("other note\n");
  });

  beforeEach(() => {
    PickerTestHooks.reset();
  });

  it("starts disarmed, arms each fault once and clears both on reset", () => {
    expect(PickerTestHooks.registryCommitFailureArmed).toBe(false);
    expect(PickerTestHooks.registryWriteInterruptionArmed).toBe(false);
    PickerTestHooks.failNextRegistryCommit();
    PickerTestHooks.interruptNextRegistryWrite();
    expect(PickerTestHooks.registryCommitFailureArmed).toBe(true);
    expect(PickerTestHooks.registryWriteInterruptionArmed).toBe(true);
    PickerTestHooks.reset();
    expect(PickerTestHooks.registryCommitFailureArmed).toBe(false);
    expect(PickerTestHooks.registryWriteInterruptionArmed).toBe(false);
  });

  it("S8: a failed commit returns no token and leaves no record; the next persist works", async () => {
    const before = await PickerTestHooks.listRegistrations();
    PickerTestHooks.failNextRegistryCommit();

    expect((await rejection(Picker.persist(file))).code).toBe("ioError");
    expect(PickerTestHooks.registryCommitFailureArmed).toBe(false);
    expect(await PickerTestHooks.listRegistrations()).toEqual(before);

    const token = await persist(file);
    const after = await PickerTestHooks.listRegistrations();
    expect(after.length).toBe(before.length + 1);
    expect(after).toContain(token);
    const restored = await Picker.restore(token);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("persisted note\n");
  });

  it("S8: a failed forget commit keeps the registration restorable; the next forget removes it", async () => {
    const token = await persist(other);
    const before = await PickerTestHooks.listRegistrations();
    expect(before).toContain(token);
    PickerTestHooks.failNextRegistryCommit();

    expect((await rejection(Picker.forget(token))).code).toBe("ioError");
    expect(await PickerTestHooks.listRegistrations()).toEqual(before);
    const restored = await Picker.restore(token);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("other note\n");

    await Picker.forget(token);
    expect(await PickerTestHooks.listRegistrations()).not.toContain(token);
    expect((await rejection(Picker.restore(token))).code).toBe("notFound");
  });

  it("S8: a write interrupted before the atomic rename is never read as a registration", async () => {
    const kept = await persist(file);
    const before = await PickerTestHooks.listRegistrations();
    expect(before).toContain(kept);
    PickerTestHooks.interruptNextRegistryWrite();

    expect((await rejection(Picker.persist(other))).code).toBe("ioError");
    expect(PickerTestHooks.registryWriteInterruptionArmed).toBe(false);
    // The previous generation is still authoritative, in full.
    expect(await PickerTestHooks.listRegistrations()).toEqual(before);
    const restored = await Picker.restore(kept);

    if (restored.isDirectory) {
      throw new Error("expected a restored File");
    }

    expect(await restored.text()).toBe("persisted note\n");

    // The leftover temporary generation does not block or corrupt the next commit.
    const later = await persist(other);
    const after = await PickerTestHooks.listRegistrations();
    expect(after.length).toBe(before.length + 1);
    expect(after).toContain(later);
    expect(after).toContain(kept);
  });
});
