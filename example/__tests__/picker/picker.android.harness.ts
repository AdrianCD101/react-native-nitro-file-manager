import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  waitUntil,
} from "react-native-harness";
import { FileSystem, Picker, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory, File, PickFileOptions } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { rejection } from "../harnessSupport";
import { BACKING, discard, names, sourceUri, directoryUri } from "./pickerHarnessSupport";
import { gateFree, tracked } from "./pickerHoldSupport";

/**
 * Android-only picker subjects with one test each. They share one app launch (ADR 0019);
 * each keeps its own describe and setup, and resets the picker test hooks it relies on.
 */

/**
 * C3 on Android against a provider that is still downloading. `slowopen-`
 * documents of the example's `HarnessDocumentsProvider` block their read open for 20 s,
 * the way Google Drive opens a file that is not on the device yet, and give up at once
 * when the caller's `CancellationSignal` is cancelled. Abort must reach the provider
 * during that open: the pick rejects `cancelled`, the provider sees the cancellation,
 * and staging is gone long before the open would have finished. The provider logs its
 * events to `cacheDir/harness-slow-open/events.txt` (see `HarnessSlowOpen.kt`).
 * Sources stay ASCII only.
 */
const SLOW_OPEN_DELAY = 20_000;

/** Well under the provider's delay: anything slower means the open was not cancelled. */
const PROMPT = 3000;

const EVENTS = `${FileSystem.cacheDirectory}harness-slow-open/events.txt`;

async function events(): Promise<Array<string>> {
  const file = FileSystem.createFile(EVENTS);

  if (!file.exists) {
    return [];
  }

  return (await file.text()).split("\n").filter((line) => line.length > 0);
}

describe("Picker abort during a slow provider open (Android)", () => {
  let backing: Directory;
  let staging: Directory;
  let published: Directory;
  const imported: Array<File> = [];

  beforeAll(() => {
    backing = FileSystem.createDirectory(BACKING);
    staging = FileSystem.createDirectory(PickerTestHooks.importStagingDirectory);
    published = FileSystem.createDirectory(PickerTestHooks.importPublishedDirectory);
  });

  beforeEach(async () => {
    PickerTestHooks.reset();
    // Earlier suites may leave imports that the abort sweep is allowed to remove.
    // Own an empty baseline so cleanup cannot change a snapshot of unrelated copies.
    await published.remove({ idempotent: true });
    await FileSystem.createFile(EVENTS).remove({ idempotent: true });
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("slowopen-cloud.bin").writeText("not downloaded yet\n");
    await backing.createFile("local.txt").writeText("already on the device\n");
  });

  afterEach(async () => {
    // An open that ignored the abort still finishes its full delay; let it unwind here
    // so its late cleanup cannot leak into the next suite.
    await waitUntil(async () => (await names(staging)).length === 0, SLOW_OPEN_DELAY + 10_000);
    PickerTestHooks.reset();
    await gateFree();

    for (const file of imported.splice(0)) {
      await discard(file);
    }
  });

  afterAll(async () => {
    await FileSystem.createFile(EVENTS).remove({ idempotent: true });
    await backing.remove({ idempotent: true });
  });

  it("C3: abort during a blocked provider open cancels the open, cleans staging and rejects promptly", async () => {
    expect(await names(published)).toEqual([]);
    PickerTestHooks.scriptNextSelection([sourceUri("slowopen-cloud.bin")], false);
    const controller = new AbortController();
    const pick = tracked(Picker.pickFiles({ signal: controller.signal }));

    // The import is parked inside the provider's open, holding its staging area.
    await waitUntil(async () => (await events()).some((line) => line.startsWith("open\t")), 10_000);
    expect((await names(staging)).length).toBe(1);

    const abortedAt = Date.now();
    controller.abort();
    const aborted = await pick.settled;
    expect(Date.now() - abortedAt).toBeLessThan(PROMPT);
    expect(aborted.outcome).toBe("rejected");

    if (aborted.outcome === "rejected") {
      expect(aborted.error.code).toBe("cancelled");
    }

    // Cleanup finished before the cancellation was reported (ADR 0021).
    expect(await names(staging)).toEqual([]);
    // The provider was handed a signal and saw it cancelled: the download stopped.
    await waitUntil(async () => (await events()).includes("cancelled\tslowopen-cloud.bin"), PROMPT);
    expect(Date.now() - abortedAt).toBeLessThan(SLOW_OPEN_DELAY / 2);

    const log = await events();
    expect(log[0]).toBe("open\tslowopen-cloud.bin\tsignal");
    expect(log).not.toContain("served\tslowopen-cloud.bin");
    expect(PickerTestHooks.importSinksOpened).toBe(0);
    expect(await names(published)).toEqual([]);
    expect(pick.settlements).toBe(1);
    expect(await FileSystem.createFile(`${BACKING}slowopen-cloud.bin`).text()).toBe(
      "not downloaded yet\n",
    );

    // The cancelled request left nothing behind that blocks the next one.
    await gateFree();
    PickerTestHooks.scriptNextSelection([sourceUri("local.txt")], false);
    const fresh = await Picker.pickFiles();
    imported.push(...fresh);
    const [copy] = fresh;
    expect(fresh.length).toBe(1);

    if (copy === undefined) {
      throw new Error("expected a fresh copy");
    }

    expect(await copy.text()).toBe("already on the device\n");
    expect(pick.settlements).toBe(1);
  });
});

// AP-4 on Android: scripted selections of the example's own controlled
// provider (HarnessDocumentsProvider) exercise copy isolation. Source-app
// inspection and empty private-folder sweeping are outside this test.
const ORIGINAL_BYTES = [0x00, 0x41, 0x50, 0x34, 0x0a, 0x7f, 0x80, 0xff];

const UNRELATED_BYTES = [0xff, 0x10, 0x00, 0x55, 0x4e, 0x52, 0x45, 0x4c, 0x0a];

const EDITED_BYTES = [0x45, 0x44, 0x49, 0x54, 0x00];

/** Check live identity and read the recorded location through a fresh object. */
async function expectIntact(
  file: File,
  uri: string,
  parentUri: string | undefined,
  basename: string,
  expectedBytes: Array<number>,
): Promise<void> {
  expect(file.uri).toBe(uri);
  expect(file.parentUri).toBe(parentUri);
  expect(file.basename).toBe(basename);
  expect(file.exists).toBe(true);
  expect(file.size).toBe(expectedBytes.length);
  expect(Array.from(new Uint8Array(await file.bytes()))).toEqual(expectedBytes);

  const independent = FileSystem.createFile(uri);
  expect(independent.exists).toBe(true);
  expect(independent.parentUri).toBe(parentUri);
  expect(independent.basename).toBe(basename);
  expect(independent.size).toBe(expectedBytes.length);
  expect(Array.from(new Uint8Array(await independent.bytes()))).toEqual(expectedBytes);
}

describe("AP-4: Android copy edit/remove isolation", () => {
  const cases: Array<{ label: string; options: PickFileOptions | undefined }> = [
    { label: "explicit copy mode", options: { mode: "copy" } },
    { label: "default copy mode", options: undefined },
  ];

  for (const { label, options } of cases) {
    it(`${label}: edits and deletion leave the original and an unrelated import intact`, async () => {
      PickerTestHooks.reset();

      // The provider serves the shared backing directory; own it for this test.
      const backing = FileSystem.createDirectory(BACKING);
      await backing.remove({ idempotent: true });
      backing.create();

      const outputs: Array<File> = [];

      try {
        const sourceFile = backing.createFile("original.bin");
        const unrelatedFile = backing.createFile("unrelated.bin");
        await sourceFile.writeBytes(new Uint8Array(ORIGINAL_BYTES).buffer);
        await unrelatedFile.writeBytes(new Uint8Array(UNRELATED_BYTES).buffer);

        // The sources as the provider spells them (what the picker would hand back).
        const originalUri = sourceUri("original.bin");
        const unrelatedSourceUri = sourceUri("unrelated.bin");
        const original = FileSystem.createFile(originalUri);
        const unrelatedSource = FileSystem.createFile(unrelatedSourceUri);
        const originalParent = original.parentUri;
        const unrelatedSourceParent = unrelatedSource.parentUri;
        await expectIntact(original, originalUri, originalParent, "original.bin", ORIGINAL_BYTES);
        await expectIntact(
          unrelatedSource,
          unrelatedSourceUri,
          unrelatedSourceParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );

        PickerTestHooks.scriptNextSelection([unrelatedSourceUri], false);
        const unrelated = await Picker.pickFile({ mode: "copy" });

        if (unrelated === undefined) {
          throw new Error("expected an unrelated completed import");
        }

        outputs.push(unrelated);
        const unrelatedUri = unrelated.uri;
        const unrelatedParent = unrelated.parentUri;
        expect(unrelatedUri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
        expect(unrelatedUri).not.toBe(unrelatedSourceUri);
        await expectIntact(
          unrelated,
          unrelatedUri,
          unrelatedParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );

        PickerTestHooks.scriptNextSelection([originalUri], false);
        const copy = await Picker.pickFile(options ?? { mode: "copy" });

        if (copy === undefined) {
          throw new Error("expected a successful copy-mode import");
        }

        outputs.push(copy);
        const copyUri = copy.uri;
        const copyParent = copy.parentUri;
        expect(copyUri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
        expect(copyUri).not.toBe(originalUri);
        expect(copyUri).not.toBe(unrelatedUri);
        expect(copyParent).not.toBe(originalParent);
        expect(copyParent).not.toBe(unrelatedParent);
        await expectIntact(copy, copyUri, copyParent, "original.bin", ORIGINAL_BYTES);

        // Shorter binary replacement proves exact truncation of the copy only.
        await copy.writeBytes(new Uint8Array(EDITED_BYTES).buffer);
        await expectIntact(copy, copyUri, copyParent, "original.bin", EDITED_BYTES);
        await expectIntact(original, originalUri, originalParent, "original.bin", ORIGINAL_BYTES);
        await expectIntact(
          unrelated,
          unrelatedUri,
          unrelatedParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );
        await expectIntact(
          unrelatedSource,
          unrelatedSourceUri,
          unrelatedSourceParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );
        expect(await names(backing)).toEqual(["original.bin", "unrelated.bin"]);

        await copy.remove();
        expect(copy.uri).toBe(copyUri);
        expect(copy.exists).toBe(false);
        expect(FileSystem.createFile(copyUri).exists).toBe(false);

        for (const read of [
          () => copy.bytes(),
          () => copy.text(),
          () => copy.base64(),
          () => FileSystem.createFile(copyUri).bytes(),
        ]) {
          const error = await rejection(read());
          expect(error).toBeInstanceOf(FileSystemError);
          expect(error.code).toBe("notFound");
        }

        await expectIntact(original, originalUri, originalParent, "original.bin", ORIGINAL_BYTES);
        await expectIntact(
          unrelated,
          unrelatedUri,
          unrelatedParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );
        await expectIntact(
          unrelatedSource,
          unrelatedSourceUri,
          unrelatedSourceParent,
          "unrelated.bin",
          UNRELATED_BYTES,
        );
        expect(await names(backing)).toEqual(["original.bin", "unrelated.bin"]);
      } finally {
        try {
          await Promise.all(outputs.map((output) => discard(output)));
        } finally {
          try {
            await backing.remove({ idempotent: true });
          } finally {
            PickerTestHooks.reset();
          }
        }
      }
    });
  }
});

/**
 * Regression: a live holder can outlast PickerTestHooks.reset(). Its eventual Android
 * grant release must not enter the next reset's counters, while a grant acquired after reset
 * must still be counted. The test drops holders through the native test seam so it does not
 * depend on Hermes collection timing.
 */
describe("Picker grant counter epochs (Android)", () => {
  const OLD = "counter-epoch-old";
  const CURRENT = "counter-epoch-current";
  let backing: Directory;
  const holders = new Set<Directory>();
  const tokens = new Set<string>();

  async function pick(name: string): Promise<Directory> {
    const uri = directoryUri(name);
    PickerTestHooks.scriptNextSelection([uri], true);
    const picked = await Picker.pickDirectory();

    if (picked === undefined) {
      throw new Error(`expected a picked directory: ${name}`);
    }

    holders.add(picked);

    return picked;
  }

  async function persist(directory: Directory): Promise<string> {
    const token = await Picker.persist(directory);
    tokens.add(token);

    return token;
  }

  async function forget(token: string): Promise<void> {
    tokens.delete(token);
    await Picker.forget(token);
  }

  function dispose(directory: Directory): void {
    holders.delete(directory);
    nativeEntryOf(directory).dispose();
  }

  beforeEach(async () => {
    PickerTestHooks.revokeGrant(directoryUri(OLD));
    PickerTestHooks.revokeGrant(directoryUri(CURRENT));
    PickerTestHooks.reset();
    backing = FileSystem.createDirectory(BACKING);
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createDirectory(OLD).createFile("old.txt").writeText("old\n");
    await backing.createDirectory(CURRENT).createFile("current.txt").writeText("current\n");
  });

  afterEach(async () => {
    for (const token of tokens) {
      await forget(token);
    }

    for (const directory of holders) {
      dispose(directory);
    }

    await PickerTestHooks.listRegistrations();
    PickerTestHooks.reset();
    PickerTestHooks.revokeGrant(directoryUri(OLD));
    PickerTestHooks.revokeGrant(directoryUri(CURRENT));
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await FileSystem.createDirectory(BACKING).remove({ idempotent: true });
  });

  it("ignores a pre-reset holder release but counts the current epoch release", async () => {
    const old = await pick(OLD);
    const oldToken = await persist(old);
    await forget(oldToken);

    // Simulate the next test resetting its counters while the old entry remains live.
    PickerTestHooks.reset();
    dispose(old);
    await PickerTestHooks.listRegistrations();
    expect(PickerTestHooks.grantsAcquired).toBe(0);
    expect(PickerTestHooks.grantsReleased).toBe(0);
    expect(PickerTestHooks.hasPersistedGrant(directoryUri(OLD))).toBe(false);

    const current = await pick(CURRENT);
    const currentToken = await persist(current);
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(PickerTestHooks.grantsReleased).toBe(0);

    await forget(currentToken);
    dispose(current);
    await PickerTestHooks.listRegistrations();
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(PickerTestHooks.grantsReleased).toBe(1);
    expect(PickerTestHooks.hasPersistedGrant(directoryUri(CURRENT))).toBe(false);
  });
});
