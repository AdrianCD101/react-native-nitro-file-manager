import { expect } from "react-native-harness";
import type { File } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { code } from "../harnessSupport";

/** Cancel at a deterministic first-step barrier, then retry after resources close. */
export async function cancelAndRetryHash(file: File, digest: string): Promise<void> {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextRequest(10_000);
  const pending = code(file.hash("sha256", { signal: controller.signal }));

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);
    controller.abort();
    FileSystemTestHooks.releaseRequestHold();
    expect(await pending).toBe("cancelled");
    expect(await file.hash("sha256")).toBe(digest);
  } finally {
    FileSystemTestHooks.releaseRequestHold();
    await pending;
  }
}
