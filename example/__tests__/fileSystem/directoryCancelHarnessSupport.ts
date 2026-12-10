import type { CancelOptions, Directory } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code } from "../harnessSupport";

export type DirectoryCall = "getSize" | "list" | "listInfo";

export const DIRECTORY_CALLS: ReadonlyArray<DirectoryCall> = ["getSize", "list", "listInfo"];

export async function runDirectoryCall(
  directory: Directory,
  call: DirectoryCall,
  options?: CancelOptions,
): Promise<number | Array<string>> {
  if (call === "getSize") {
    return directory.getSize(options);
  }

  const uris =
    call === "list"
      ? (await directory.list(options)).map((entry) => entry.uri)
      : (await directory.listInfo(options)).map((row) => row.uri);

  return uris.sort();
}

// The hold parks after the first entry, or before the commit when there is none.
export async function stopDirectoryCall(
  directory: Directory,
  call: DirectoryCall,
): Promise<string> {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextRequest(10_000);
  const pending = code(runDirectoryCall(directory, call, { signal: controller.signal }));

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();

    return await pending;
  } finally {
    FileSystemTestHooks.releaseRequestHold();
    await pending;
  }
}
