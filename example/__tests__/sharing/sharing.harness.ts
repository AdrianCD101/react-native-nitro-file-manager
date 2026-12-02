import { beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { batchIds } from "./sharingHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

// These cases never need to interact with the system sheet. Actual recipient,
// progress/cancellation-race, cache lifetime and iPad checks are manual.
async function code(result: Promise<unknown>): Promise<string> {
  expect(result).toBeInstanceOf(Promise);

  try {
    await result;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }

  throw new Error("Expected sharing to reject without presenting");
}

describe("Sharing preflight and preparation failures", () => {
  setupBalancedLifetimeCheck();

  const root = setupCacheRoot("harness-sharing");
  let file: File;
  beforeAll(async () => {
    file = root.createFile("report.txt");
    await file.writeText("original stays untouched");
  });

  it("rejects a missing attachment without presenting any part of the batch", async () => {
    const missing = FileSystem.file(`${root.uri}missing.txt`);
    expect(
      await code(
        Sharing.share([file, missing], {
          text: "R\u00e9sum\u00e9 \u65e5\u672c\nDo not present a partial batch",
          subject: "Missing attachment",
        }),
      ),
    ).toBe("notFound");
    expect(await file.text()).toBe("original stays untouched");
    expect(missing.exists).toBe(false);
    // A second failure exercises reservation cleanup rather than leaking a busy gate.
    expect(await code(Sharing.share(missing))).toBe("notFound");
  });

  it("rejects busy while a picker holds the presentation gate, and copies and presents nothing", async () => {
    await PickerTestHooks.reservePresentation();
    const attempts = SharingTestHooks.sharePresentationAttempts;
    const before = (await batchIds()).sort();

    try {
      expect(await code(Sharing.share(file))).toBe("busy");
      expect(SharingTestHooks.sharePresentationAttempts).toBe(attempts);
      expect((await batchIds()).sort()).toEqual(before);
      // The refusal left the picker's hold in place.
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
    } finally {
      await PickerTestHooks.releasePresentation();
    }

    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(await file.text()).toBe("original stays untouched");
  });
});
