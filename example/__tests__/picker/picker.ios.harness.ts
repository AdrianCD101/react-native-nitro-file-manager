import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "react-native-harness";
import { FileSystem, Picker, FileSystemError } from "react-native-nitro-file-manager";
import type { Directory, File, PickFileOptions } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { rejection } from "../harnessSupport";
import {
  BACKING,
  directoryUri,
  discard,
  names,
  sourceUri,
  expectCounters,
  expectNothingPublished,
} from "./pickerHarnessSupport";
import { gateFree, tracked } from "./pickerHoldSupport";

/**
 * iOS-only picker subjects with one test each. They share one app launch (ADR 0019); each
 * keeps its own describe and setup, and resets the picker test hooks it relies on.
 */

const HOLD_TIMEOUT = 10_000;

const PROMPT = 3000;

/**
 * C3 on iOS without an iCloud account: a test presenter blocks the real
 * NSFileCoordinator claim for a local sandbox file. Cancelling must cancel the
 * coordinator, let the worker unwind and clean its request-owned staging.
 */
describe("Picker coordination cancellation (iOS)", () => {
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
    await backing.remove({ idempotent: true });
    backing.create();
    await backing.createFile("first.txt").writeText("first source\n");
  });

  afterEach(async () => {
    PickerTestHooks.reset();
    await gateFree();

    for (const file of imported.splice(0)) {
      await discard(file);
    }
  });

  afterAll(async () => {
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  });

  it("cancels a blocked coordination, cleans staging and recovers on a fresh pick", async () => {
    const publishedBefore = await names(published);
    PickerTestHooks.holdNextSnapshotRead(sourceUri("first.txt"), HOLD_TIMEOUT);
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);

    const controller = new AbortController();
    const pick = tracked(Picker.pickFile({ signal: controller.signal }));

    try {
      // The hold is entered by the real NSFilePresenter callback while
      // NSFileCoordinator is waiting for permission to read the source.
      expect(await PickerTestHooks.awaitSnapshotReadHold(PROMPT)).toBe(false);
      expect(PickerTestHooks.snapshotReadHoldState).toBe("held");

      const abortedAt = Date.now();
      controller.abort();
      const aborted = await pick.settled;
      expect(Date.now() - abortedAt).toBeLessThan(PROMPT);
      expect(aborted.outcome).toBe("rejected");

      if (aborted.outcome === "rejected") {
        expect(aborted.error.code).toBe("cancelled");
      }

      expect(pick.settlements).toBe(1);

      // Cleanup finished, while the provider coordination stays blocked, before the
      // cancellation was reported (ADR 0021).
      expect(await names(staging)).toEqual([]);
      await expectNothingPublished(published, publishedBefore);
      expect(PickerTestHooks.snapshotReadHoldState).toBe("held");
    } finally {
      PickerTestHooks.releaseSnapshotReadHold();
    }

    // The cancelled request left no gate or staging behind, so a later pick can
    // use the same source and publish normally.
    await gateFree();
    PickerTestHooks.scriptNextSelection([sourceUri("first.txt")], false);
    const fresh = await Picker.pickFile();

    if (fresh === undefined) {
      throw new Error("expected a fresh import");
    }

    imported.push(fresh);
    expect(fresh.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
    expect(await fresh.text()).toBe("first source\n");
  });
});

// AP-4: same-app sandbox selections exercise copy isolation, not Files UI
// or source-app inspection. Empty private-folder sweeping has its own suite.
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

describe("AP-4: iOS copy edit/remove isolation", () => {
  const cases: Array<{ label: string; options: PickFileOptions | undefined }> = [
    { label: "default copy mode", options: undefined },
    { label: "explicit copy mode", options: { mode: "copy" } },
  ];

  for (const { label, options } of cases) {
    it(`${label}: edits and deletion leave the original and an unrelated import intact`, async () => {
      PickerTestHooks.reset();

      // Create a fresh, exclusively owned root; never remove the shared backing
      // directory or take ownership of imports left by another suite/driver.
      const root = FileSystem.createDirectory(
        `${FileSystem.cacheDirectory}harness-ap4-copy-isolation-${Date.now()}-${Math.random().toString(36).slice(2)}/`,
      );

      root.create();

      const outputs: Array<File> = [];

      try {
        const original = root.createFile("original.bin");
        const unrelatedSource = root.createFile("unrelated.bin");
        await original.writeBytes(new Uint8Array(ORIGINAL_BYTES).buffer);
        await unrelatedSource.writeBytes(new Uint8Array(UNRELATED_BYTES).buffer);

        const originalUri = original.uri;
        const originalParent = original.parentUri;
        const unrelatedSourceUri = unrelatedSource.uri;
        const unrelatedSourceParent = unrelatedSource.parentUri;
        expect(originalUri).toBe(`${root.uri}original.bin`);
        expect(originalParent).toBe(root.uri);
        expect(unrelatedSourceUri).toBe(`${root.uri}unrelated.bin`);
        expect(unrelatedSourceParent).toBe(root.uri);

        // A completed, independent request must survive the later import and
        // every mutation of that later request's result.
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
        const copy = await Picker.pickFile(options);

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

        // Replacement is shorter and binary, proving exact truncation rather
        // than merely finding an appended marker in a shared file.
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
        expect(await names(root)).toEqual(["original.bin", "unrelated.bin"]);

        await copy.remove();
        expect(copy.uri).toBe(copyUri);
        expect(copy.exists).toBe(false);
        expect(FileSystem.createFile(copyUri).exists).toBe(false);

        // Verify real wrapper errors, not just a missing metadata flag. Both
        // the retained result and a new object at its old location must fail.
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
        expect(await names(root)).toEqual(["original.bin", "unrelated.bin"]);
      } finally {
        try {
          // discard removes only the request folder derived from each result
          // tracked immediately on return, including the already-deleted copy.
          await Promise.all(outputs.map((output) => discard(output)));
        } finally {
          try {
            await root.remove({ idempotent: true });
          } finally {
            PickerTestHooks.reset();
          }
        }
      }
    });
  }
});

/**
 * AP-18 / M1 on iOS: a well-formed MIME filter with no platform type rejects before any native
 * request or presentation instead of broadening the chooser. Android has no such filter, because
 * it accepts any well-formed MIME in EXTRA_MIME_TYPES (gap-doc ambiguity 4). The suite keeps the
 * name of the shared counter suite in pickerCounters.harness.ts.
 */
describe("Picker native request and presentation counters", () => {
  beforeEach(() => {
    PickerTestHooks.reset();
  });

  it("AP-18: an unrepresentable but well-formed filter rejects with no request and no UI (iOS)", async () => {
    for (const type of ["application/x-nitro-unrepresentable", "application/*"]) {
      expect((await rejection(Picker.pickFile({ types: [type] }))).code).toBe("invalidArgument");
      expect((await rejection(Picker.pickFiles({ types: ["image/png", type] }))).code).toBe(
        "invalidArgument",
      );
    }

    expectCounters(0, 0);
  });
});

// AP-3 / P4 on iOS: one scripted multi-selection of same-name
// sources in different folders. The claim is the library's copy logic, not the Files UI.
// Bytes are arrays so the source stays ASCII with no raw NUL.
const FIRST_BYTES = [0x46, 0x49, 0x52, 0x53, 0x54, 0x00, 0x0a, 0xff];

const SECOND_BYTES = [0x53, 0x45, 0x43, 0x4f, 0x4e, 0x44, 0x00, 0x80, 0x7f, 0x0a];

const THIRD_BYTES = [0x00, 0x00, 0x54, 0x48, 0x49, 0x52, 0x44];

const SAME_NAME_EDITED_BYTES = [0x45, 0x44, 0x00];

async function bytesOf(file: File): Promise<Array<number>> {
  return Array.from(new Uint8Array(await file.bytes()));
}

describe("AP-3: iOS same-name multi-selection isolation", () => {
  it("copies three same-name sources to distinct, complete, isolated files", async () => {
    PickerTestHooks.reset();

    const root = FileSystem.createDirectory(
      `${FileSystem.cacheDirectory}harness-ap3-same-name-${Date.now()}-${Math.random().toString(36).slice(2)}/`,
    );

    root.create();

    const outputs: Array<File> = [];

    try {
      const fixtures: Array<{ dir: string; bytes: Array<number> }> = [
        { dir: "first", bytes: FIRST_BYTES },
        { dir: "second", bytes: SECOND_BYTES },
        { dir: "third", bytes: THIRD_BYTES },
      ];

      const sources: Array<File> = [];
      const folders: Array<Directory> = [];

      for (const { dir, bytes } of fixtures) {
        const folder = root.createDirectory(dir);

        folders.push(folder);
        const source = folder.createFile("report.bin");
        await source.writeBytes(new Uint8Array(bytes).buffer);
        sources.push(source);
      }

      const sourceUris = sources.map((source) => source.uri);
      expect(new Set(sourceUris).size).toBe(3);

      PickerTestHooks.scriptNextSelection(sourceUris, false);
      const copies = await Picker.pickFiles({ mode: "copy" });
      outputs.push(...copies);

      expect(copies.length).toBe(3);
      expect(copies.map((copy) => copy.basename)).toEqual([
        "report.bin",
        "report.bin",
        "report.bin",
      ]);

      const uris = copies.map((copy) => copy.uri);
      const parents = copies.map((copy) => copy.parentUri);
      expect(new Set(uris).size).toBe(3);
      expect(new Set(parents).size).toBe(3);

      for (const [index, copy] of copies.entries()) {
        expect(copy.uri.startsWith(PickerTestHooks.importPublishedDirectory)).toBe(true);
        expect(copy.uri).not.toBe(sourceUris[index]);
        expect(copy.exists).toBe(true);
        expect(copy.size).toBe(fixtures[index].bytes.length);
        expect(await bytesOf(copy)).toEqual(fixtures[index].bytes);
        expect(await bytesOf(FileSystem.createFile(copy.uri))).toEqual(fixtures[index].bytes);
      }

      // Editing one copy changes neither the other copies nor any source.
      await copies[1].writeBytes(new Uint8Array(SAME_NAME_EDITED_BYTES).buffer);
      expect(await bytesOf(copies[1])).toEqual(SAME_NAME_EDITED_BYTES);
      expect(await bytesOf(copies[0])).toEqual(FIRST_BYTES);
      expect(await bytesOf(copies[2])).toEqual(THIRD_BYTES);

      for (const [index, source] of sources.entries()) {
        expect(await bytesOf(source)).toEqual(fixtures[index].bytes);
        expect(await names(folders[index])).toEqual(["report.bin"]);
      }

      expect(uris).toEqual(copies.map((copy) => copy.uri));
      expect(parents).toEqual(copies.map((copy) => copy.parentUri));
    } finally {
      try {
        await Promise.all(outputs.map((output) => discard(output)));
      } finally {
        try {
          await root.remove({ idempotent: true });
        } finally {
          PickerTestHooks.reset();
        }
      }
    }
  });
});

/**
 * On iOS, a security scope started before PickerTestHooks.reset() and stopped after it
 * belongs to an earlier test, so it must not move this test's counters.
 */
describe("Picker grant counter epochs (iOS)", () => {
  const OLD = "counter-epoch-old";
  const CURRENT = "counter-epoch-current";
  let backing: Directory;
  const holders = new Set<Directory>();
  const tokens = new Set<string>();

  async function pick(name: string): Promise<Directory> {
    PickerTestHooks.scriptNextSelection([directoryUri(name)], false);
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

    const current = await pick(CURRENT);
    const currentToken = await persist(current);
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(PickerTestHooks.grantsReleased).toBe(0);

    await forget(currentToken);
    dispose(current);
    await PickerTestHooks.listRegistrations();
    expect(PickerTestHooks.grantsAcquired).toBe(1);
    expect(PickerTestHooks.grantsReleased).toBe(1);
  });
});
