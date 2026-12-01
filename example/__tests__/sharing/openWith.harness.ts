import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

async function rejection(promise: Promise<unknown>): Promise<string> {
  expect(promise).toBeInstanceOf(Promise);

  try {
    await promise;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error.code;
    }

    throw error;
  }

  throw new Error("Expected open-with rejection");
}

describe("Open with preflight and presentation ownership", () => {
  setupBalancedLifetimeCheck();

  // Registered before the root, so each reset runs before the root is emptied or removed.
  beforeAll(() => {
    PickerTestHooks.reset();
  });

  afterAll(() => {
    PickerTestHooks.reset();
  });

  const root = setupCacheRoot("harness-open-with");
  let file: File;

  beforeAll(async () => {
    file = root.createFile("original.txt");
    await file.writeText("Keep the original available");
  });

  it("rejects missing files and releases the gate for the next request", async () => {
    const missing = FileSystem.createFile(`${root.uri}missing.pdf`);
    expect(await rejection(Sharing.open(missing))).toBe("notFound");
    expect(await rejection(Sharing.open(missing))).toBe("notFound");
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(await file.text()).toBe("Keep the original available");
  });

  it("rejects open while the picker test hook owns the real gate without releasing its reservation", async () => {
    // Android abort cannot dismiss a real document chooser. Reserve the shared
    // gate without OS UI; actual picker/open interaction remains a device QA case.
    await PickerTestHooks.reservePresentation();
    const openAttempts = SharingTestHooks.openInPresentationAttempts;

    try {
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      expect(await rejection(Sharing.open(file))).toBe("invalidArgument");
      // Refused before presentation: no Open In menu was attempted.
      expect(SharingTestHooks.openInPresentationAttempts).toBe(openAttempts);
      expect(await PickerTestHooks.hasPresentation()).toBe(true);
      expect(await file.text()).toBe("Keep the original available");
    } finally {
      await PickerTestHooks.releasePresentation();
      expect(await PickerTestHooks.hasPresentation()).toBe(false);
    }

    expect(await rejection(Sharing.open(FileSystem.createFile(`${root.uri}missing.pdf`)))).toBe(
      "notFound",
    );
  });

  it("records open-in callbacks only for a presented menu, and forgets them on clear", async () => {
    // The order itself needs the real open-in menu (AS-18 QA). Here: a request that
    // rejects before presentation records nothing, and clearing leaves an empty log.
    SharingTestHooks.clearOpenInCallbacks();
    expect(SharingTestHooks.openInCallbacks()).toEqual([]);
    expect(await rejection(Sharing.open(FileSystem.createFile(`${root.uri}missing.pdf`)))).toBe(
      "notFound",
    );
    expect(SharingTestHooks.openInCallbacks()).toEqual([]);
  });

  it.todo("noHandler: requires a controlled target without a matching or wildcard viewer");
});
