import { expect } from "react-native-harness";
import type { FileSystemEntry, RelocationOptions } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { rejection } from "../harnessSupport";

export async function cancelCopy(
  source: FileSystemEntry,
  destination: FileSystemEntry,
): Promise<void> {
  expect((await stopCopy(source, destination)).code).toBe("cancelled");
  expect(destination.exists).toBe(false);
  await source.copy(destination);
  expect(destination.exists).toBe(true);
}

/** Stop at the first chunk or the no-chunk completion barrier, waiting for cleanup. */
export async function stopCopy(
  source: FileSystemEntry,
  destination: FileSystemEntry,
  options?: RelocationOptions,
) {
  const controller = new AbortController();
  FileSystemTestHooks.holdNextRequest(10_000);
  const pending = rejection(source.copy(destination, { ...options, signal: controller.signal }));

  try {
    await FileSystemTestHooks.awaitRequestHold(10_000);

    if (!options?.overwrite) {
      expect(destination.exists).toBe(true);
    }

    controller.abort();
    FileSystemTestHooks.releaseRequestHold();

    return await pending;
  } finally {
    FileSystemTestHooks.releaseRequestHold();
    await pending;
  }
}
