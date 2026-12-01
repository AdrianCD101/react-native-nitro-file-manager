import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code, setupCacheRoot } from "../harnessSupport";
import { sourceUri } from "../picker/pickerHarnessSupport";
import {
  DIRECTORY_CALLS,
  runDirectoryCall,
  stopDirectoryCall,
} from "./directoryCancelHarnessSupport";
import type { DirectoryCall } from "./directoryCancelHarnessSupport";

/** The provider reports no size for `unknown-size` names, so getSize counts these bytes in chunks. */
const UNSIZED = "u".repeat(100_000);

/** 100,000 unsized bytes plus "hello"; the folder's immediate children. */
function whole(call: DirectoryCall): number | Array<string> {
  return call === "getSize"
    ? 100_005
    : [sourceUri("directory-cancel/nested"), sourceUri("directory-cancel/unknown-size-a.txt")];
}

describe("Directory request cancellation in an Android picked folder", () => {
  const backing = setupCacheRoot("harness-saf");
  const folder = FileSystem.createDirectory(sourceUri("directory-cancel"));

  beforeEach(async () => {
    const local = FileSystem.createDirectory(`${backing.uri}directory-cancel/`);
    await local.remove({ idempotent: true });
    local.create();
    await local.createFile("unknown-size-a.txt").writeText(UNSIZED);
    await local.createDirectory("nested").createFile("b.txt").writeText("hello");
  });

  for (const call of DIRECTORY_CALLS) {
    it(`${call} stops at the hold and fails at its timeout, then returns the whole result`, async () => {
      expect(await stopDirectoryCall(folder, call)).toBe("cancelled");
      expect(await runDirectoryCall(folder, call)).toEqual(whole(call));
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
