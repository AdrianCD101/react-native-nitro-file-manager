import { Platform } from "react-native";
import {
  describe,
  it,
  expect,
  waitFor,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory, File, FileHandle } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { AUTHORITY, BACKING } from "./pickerHarnessSupport";
import { HOLD_TIMEOUT, tracked } from "./pickerHoldSupport";

// A release is counted before a later `listRegistrations()` resolves: read after it, never poll.
// The counters are process-wide, so no other suite's holder may share this suite's folder.
const IS_ANDROID = Platform.OS === "android";

const FOLDER = "final-release";

const ANDROID_TREE = `content://${AUTHORITY}/tree/${encodeURIComponent(`root/${FOLDER}`)}`;

const CONTENT = "held\n";

const NAMES = ["one.txt", "two.txt", "three.txt", "four.txt", "five.txt", "six.txt", "seven.txt"];

interface Counters {
  acquired: number;
  released: number;
}

// Outside the app containers (simulator tmp): a sandbox entry would hold no grant.
function iosFolderUri(): string {
  const match = /^(file:\/\/.*\/data)\/Containers\/Data\/Application\/[^/]+\//.exec(
    FileSystem.cacheDirectory,
  );

  if (match === null) {
    throw new Error(`unexpected cache directory ${FileSystem.cacheDirectory}`);
  }

  return `${match[1]}/tmp/nfm-${FOLDER}/`;
}

function folderUri(): string {
  return IS_ANDROID ? `${BACKING}${FOLDER}/` : iosFolderUri();
}

function sourceUri(name: string): string {
  if (IS_ANDROID) {
    return `${ANDROID_TREE}/document/${encodeURIComponent(`root/${FOLDER}/${name}`)}`;
  }

  return `${iosFolderUri()}${encodeURIComponent(name)}`;
}

// iOS starts a scope at the pick, and each persist a balanced pair to verify its bookmark.
function established(persists: number): Counters {
  return IS_ANDROID ? { acquired: 1, released: 0 } : { acquired: 1 + persists, released: persists };
}

async function counters(): Promise<Counters> {
  await PickerTestHooks.listRegistrations();

  return { acquired: PickerTestHooks.grantsAcquired, released: PickerTestHooks.grantsReleased };
}

async function expectHeld(held: Counters): Promise<void> {
  expect(await counters()).toEqual(held);

  if (IS_ANDROID) {
    expect(PickerTestHooks.hasPersistedGrant(ANDROID_TREE)).toBe(true);
  }
}

async function expectReleasedOnce(held: Counters): Promise<void> {
  const now = await counters();
  expect(now).toEqual({ acquired: held.acquired, released: held.released + 1 });
  expect(now.released).toBe(now.acquired);

  if (IS_ANDROID) {
    expect(PickerTestHooks.hasPersistedGrant(ANDROID_TREE)).toBe(false);
  }
}

describe("Picker final grant release", () => {
  let fixture: Directory;
  const holders = new Set<File>();
  const handles: Array<FileHandle> = [];
  const tokens = new Set<string>();

  async function pick(name: string): Promise<File> {
    PickerTestHooks.scriptNextSelection([sourceUri(name)], IS_ANDROID);
    const picked = await Picker.pickFile({ mode: "open" });

    if (picked === undefined) {
      throw new Error("expected a picked file");
    }

    holders.add(picked);

    return picked;
  }

  async function persist(file: File): Promise<string> {
    const token = await Picker.persist(file);
    tokens.add(token);

    return token;
  }

  function open(file: File): FileHandle {
    const handle = file.open("read");
    handles.push(handle);

    return handle;
  }

  async function forget(token: string): Promise<void> {
    tokens.delete(token);
    await Picker.forget(token);
  }

  function dispose(file: File): void {
    holders.delete(file);
    nativeEntryOf(file).dispose();
  }

  beforeAll(async () => {
    fixture = FileSystem.directory(folderUri());
    await fixture.remove({ idempotent: true });
    fixture.create({ intermediates: true });

    for (const name of NAMES) {
      await fixture.createFile(name).writeText(CONTENT);
    }
  });

  beforeEach(() => {
    if (IS_ANDROID) {
      PickerTestHooks.revokeGrant(ANDROID_TREE);
    }

    PickerTestHooks.reset();
  });

  afterEach(async () => {
    PickerTestHooks.releaseSnapshotReadHold();

    for (const handle of handles.splice(0)) {
      handle.close();
    }

    // Deleting the entry being visited is safe while iterating a Set.
    for (const file of holders) {
      dispose(file);
    }

    for (const token of tokens) {
      await forget(token);
    }

    // Count every release this test triggered before the next reset.
    await PickerTestHooks.listRegistrations();
  });

  afterAll(async () => {
    if (IS_ANDROID) {
      PickerTestHooks.revokeGrant(ANDROID_TREE);
    }

    PickerTestHooks.reset();
    await fixture.remove({ idempotent: true });
  });

  it("control: persisting establishes one grant and releases none of it", async () => {
    const file = await pick("one.txt");
    await persist(file);
    await expectHeld(established(1));
  });

  it("forget, then close: a live holder keeps the grant after both explicit calls", async () => {
    const file = await pick("two.txt");
    const first = await persist(file);
    const second = await persist(file);
    const handle = open(file);
    const held = established(2);
    await expectHeld(held);

    await forget(first);
    await forget(second);
    await expectHeld(held);
    handle.close();
    expect(handle.isOpen).toBe(false);
    await expectHeld(held);
    expect(await file.text()).toBe(CONTENT);
    await expectHeld(held);
  });

  it("close, then forget: a live holder keeps the grant after both explicit calls", async () => {
    const file = await pick("three.txt");
    const token = await persist(file);
    const handle = open(file);
    const held = established(1);

    handle.close();
    await expectHeld(held);
    await forget(token);
    await expectHeld(held);
    expect(await file.text()).toBe(CONTENT);
    await expectHeld(held);
  });

  it("final release: dispose last releases the grant once", async () => {
    const file = await pick("four.txt");
    const token = await persist(file);
    const handle = open(file);
    const held = established(1);

    await forget(token);
    handle.close();
    await expectHeld(held);
    dispose(file);
    await expectReleasedOnce(held);
    // Nitro refuses a second dispose(): it already cleared the native state.
    expect(() => nativeEntryOf(file).dispose()).toThrow();
    await expectReleasedOnce(held);
  });

  it("final release: forget last releases the grant once", async () => {
    const file = await pick("five.txt");
    const token = await persist(file);
    const handle = open(file);
    const held = established(1);

    handle.close();
    dispose(file);
    await expectHeld(held);
    await forget(token);
    await expectReleasedOnce(held);
  });

  it("final release: close last releases the grant once", async () => {
    const file = await pick("six.txt");
    const token = await persist(file);
    const handle = open(file);
    const held = established(1);

    dispose(file);
    await forget(token);
    await expectHeld(held);
    handle.close();
    await expectReleasedOnce(held);
  });

  it("L2: a read that retained its snapshot outlives dispose, and the release follows it", async () => {
    const file = await pick("seven.txt");
    const token = await persist(file);
    const held = established(1);
    PickerTestHooks.holdNextSnapshotRead(file.uri, HOLD_TIMEOUT);
    const read = tracked(file.text());

    try {
      // The parked read captured a snapshot that holds scoped access.
      expect(await PickerTestHooks.awaitSnapshotReadHold(5000)).toBe(true);
      dispose(file);
      await forget(token);
      await expectHeld(held);
      expect(read.settlements).toBe(0);
    } finally {
      PickerTestHooks.releaseSnapshotReadHold();
    }

    expect(await read.settled).toEqual({ outcome: "fulfilled", value: CONTENT });
    expect(read.settlements).toBe(1);
    // iOS frees the snapshot just after the read settles, so only this positive check waits.
    await waitFor(() => expect(PickerTestHooks.grantsReleased).toBe(held.released + 1));
    await expectReleasedOnce(held);
  });
});
