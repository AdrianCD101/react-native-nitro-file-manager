import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { FileSystemTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { code, setupCacheRoot } from "../harnessSupport";
import { BACKING, IS_ANDROID, directoryUri } from "../picker/pickerHarnessSupport";
import {
  DIRECTORY_CALLS,
  runDirectoryCall,
  stopDirectoryCall,
} from "./directoryCancelHarnessSupport";
import type { DirectoryCall } from "./directoryCancelHarnessSupport";

describe("Directory request cancellation", () => {
  const root = setupCacheRoot("harness-directory-cancel");
  const folder = FileSystem.createDirectory(`${root.uri}folder/`);
  const empty = FileSystem.createDirectory(`${root.uri}empty/`);

  beforeEach(async () => {
    await folder.remove({ idempotent: true });
    await empty.remove({ idempotent: true });
    folder.create();
    empty.create();
    await folder.createFile("a.txt").writeText("abc");
    await folder.createDirectory("nested").createFile("b.txt").writeText("hello");
  });

  /** "abc" plus "hello" is 8 bytes; the folder's immediate children are a.txt and nested. */
  function whole(call: DirectoryCall): number | Array<string> {
    return call === "getSize" ? 8 : [`${folder.uri}a.txt`, `${folder.uri}nested/`];
  }

  async function listedFolder(): Promise<Directory> {
    const entry = (await root.list()).find((candidate) => candidate.basename === "folder");

    if (entry === undefined || !entry.isDirectory) {
      throw new Error("Missing listed folder");
    }

    return entry;
  }

  for (const call of DIRECTORY_CALLS) {
    it(`${call} stops at the hold, then the same call returns the whole result`, async () => {
      expect(await stopDirectoryCall(folder, call)).toBe("cancelled");
      expect(await runDirectoryCall(folder, call)).toEqual(whole(call));
      const listed = await listedFolder();
      expect(await stopDirectoryCall(listed, call)).toBe("cancelled");
      expect(await runDirectoryCall(listed, call)).toEqual(whole(call));
      // With no entries, the hold parks just before the result commits.
      expect(await stopDirectoryCall(empty, call)).toBe("cancelled");
      expect(await runDirectoryCall(empty, call)).toEqual(call === "getSize" ? 0 : []);
    });

    it(`${call} rejects ioError when the hold times out, then runs again`, async () => {
      FileSystemTestHooks.holdNextRequest(100);

      try {
        expect(await code(runDirectoryCall(folder, call))).toBe("ioError");
        FileSystemTestHooks.releaseRequestHold();
        expect(await runDirectoryCall(folder, call)).toEqual(whole(call));
      } finally {
        FileSystemTestHooks.releaseRequestHold();
      }
    });
  }
});

describe("Directory list cancellation of a picked folder", () => {
  const backing = FileSystem.createDirectory(BACKING);
  const uri = directoryUri("cancel-list");

  it("gives back all picked-folder access before rejecting", async () => {
    let picked: Directory | undefined;
    PickerTestHooks.reset();

    if (IS_ANDROID) {
      PickerTestHooks.revokeGrant(uri);
    }

    try {
      await backing.remove({ idempotent: true });
      const fixture = FileSystem.createDirectory(`${BACKING}cancel-list/`);
      fixture.create({ intermediates: true });
      await fixture.createFile("a.txt").writeText("abc");
      fixture.createDirectory("nested");
      PickerTestHooks.scriptNextSelection([uri], IS_ANDROID);
      picked = await Picker.pickDirectory();

      if (picked === undefined) {
        throw new Error("Expected a picked folder");
      }

      await Picker.forget(await Picker.persist(picked));
      expect(PickerTestHooks.grantsAcquired - PickerTestHooks.grantsReleased).toBe(1);
      expect(await stopDirectoryCall(picked, "list")).toBe("cancelled");
      nativeEntryOf(picked).dispose();
      picked = undefined;
      // The registry call orders the counters after every release before it.
      await PickerTestHooks.listRegistrations();
      expect(PickerTestHooks.grantsReleased).toBe(PickerTestHooks.grantsAcquired);
    } finally {
      if (picked !== undefined) {
        nativeEntryOf(picked).dispose();
      }

      if (IS_ANDROID) {
        PickerTestHooks.revokeGrant(uri);
      }

      PickerTestHooks.reset();
      await backing.remove({ idempotent: true });
    }
  });
});
