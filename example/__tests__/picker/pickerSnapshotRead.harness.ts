import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import { PickerTestHooks } from "react-native-nitro-file-manager/src/testing";

import { code, setupCacheRoot } from "../harnessSupport";
import { tracked } from "./pickerHoldSupport";

/** Controlled seam checks; real iOS scoped access is qualified by the external-provider flow. */
describe("Picker snapshot read hold", () => {
  // Registered before the folder, so the reset runs before the folder is removed.
  afterAll(() => {
    PickerTestHooks.reset();
  });

  const directory = setupCacheRoot("snapshot-read-qa");
  const tokens: Array<string> = [];

  beforeAll(async () => {
    await directory.createFile("held.txt").writeText("snapshot fixture\n");
    await directory.createFile("other.txt").writeText("unrelated\n");
  });

  beforeEach(() => PickerTestHooks.reset());

  afterEach(async () => {
    PickerTestHooks.reset();

    for (const token of tokens.splice(0)) {
      await Picker.forget(token);
    }
  });

  it("L2: forget completes while a captured sandbox read is held; the read finishes once", async () => {
    const file = FileSystem.createFile(`${directory.uri}held.txt`);
    const token = await Picker.persist(file);
    tokens.push(token);
    PickerTestHooks.holdNextSnapshotRead(file.uri, 10_000);
    const read = tracked(file.text());

    try {
      // Sandbox control: the snapshot is held, but no scoped lease is claimed.
      expect(await PickerTestHooks.awaitSnapshotReadHold(5000)).toBe(false);
      expect(PickerTestHooks.snapshotReadHoldState).toBe("held");
      expect(read.settlements).toBe(0);
      expect(file.size).toBe(17);
      await Picker.forget(token);
      expect(await code(Picker.restore(token))).toBe("notFound");
      expect(await PickerTestHooks.listRegistrations()).not.toContain(token);
      expect(PickerTestHooks.snapshotReadHoldState).toBe("held");
      expect(read.settlements).toBe(0);
    } finally {
      PickerTestHooks.releaseSnapshotReadHold();
    }

    expect(await read.settled).toEqual({ outcome: "fulfilled", value: "snapshot fixture\n" });
    expect(read.settlements).toBe(1);
    expect(PickerTestHooks.snapshotReadHoldState).toBe("released");
    // The hold is one-shot; a later read is not parked.
    expect(await file.text()).toBe("snapshot fixture\n");
  });

  it("targets only the armed URI and reset releases a held read", async () => {
    const held = FileSystem.createFile(`${directory.uri}held.txt`);
    PickerTestHooks.holdNextSnapshotRead(held.uri, 10_000);
    expect(await FileSystem.createFile(`${directory.uri}other.txt`).text()).toBe("unrelated\n");
    expect(PickerTestHooks.snapshotReadHoldState).toBe("armed");
    const read = held.bytes();
    await PickerTestHooks.awaitSnapshotReadHold(5000);
    PickerTestHooks.reset();
    expect((await read).byteLength).toBe(17);
    expect(PickerTestHooks.snapshotReadHoldState).toBe("idle");
  });

  it("an unreleased read hold fails with ioError rather than passing on timeout", async () => {
    const file = FileSystem.createFile(`${directory.uri}held.txt`);
    PickerTestHooks.holdNextSnapshotRead(file.uri, 200);
    const read = code(file.text());
    await PickerTestHooks.awaitSnapshotReadHold(5000);
    expect(await read).toBe("ioError");
    expect(PickerTestHooks.snapshotReadHoldState).toBe("timed-out");
  });
});
