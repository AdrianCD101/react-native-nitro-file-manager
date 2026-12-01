import { describe, expect, it, afterAll, beforeAll, waitUntil } from "react-native-harness";
import { FileSystem, Sharing, FileSystemError } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot, codeOfSync } from "../harnessSupport";
import { batchIds, newBatches } from "./sharingHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * Android-only sharing subjects with one test each. They share one app launch (ADR 0019);
 * each keeps its own describe and setup.
 */

describe("Open with Android assets", () => {
  it("rejects assets without staging or presenting and leaves the asset readable", async () => {
    const asset = FileSystem.createFile("asset:///harness/hello.txt");
    const before = await asset.text();
    await expect(Sharing.open(asset)).rejects.toMatchObject({ code: "unsupportedScheme" });
    expect(await PickerTestHooks.hasPresentation()).toBe(false);
    expect(await asset.text()).toBe(before);
  });
});

// SH10 later-attachment failure with a real read error on Android. iOS has no streaming
// provider, so its counterpart is the injected fault in shareFaults.harness.ts.
// Test sources stay ASCII only.

const FIRST_TEXT = "first attachment stays whole\n";

async function share(files: Array<File>) {
  let settlements = 0;
  let outcome: string;
  let message = "";

  try {
    await Sharing.share(files);
    outcome = "fulfilled";
  } catch (error) {
    outcome = error instanceof FileSystemError ? error.code : String(error);
    message = error instanceof Error ? error.message : String(error);
  }

  settlements += 1;

  return { message, outcome, settlements };
}

describe("Sharing a streamed attachment that fails mid-copy (Android provider)", () => {
  // HarnessContentProvider serves `failstream-` names as a 16-byte prefix and then closes
  // the reliable pipe with an error: a real read failure, not an injected one.
  const backing = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);
  const name = "failstream-sh10-later.txt";
  const streamed = FileSystem.createFile(`content://com.nitrofilemanagerexample.harness/${name}`);

  // Registered before the root, so these hooks run before it is emptied or removed.
  beforeAll(async () => {
    SharingTestHooks.reset();

    if (!backing.exists) {
      backing.create();
    }

    await backing.createFile(name).writeText("0123456789abcdef and the rest never arrives\n");
  });

  afterAll(async () => {
    SharingTestHooks.reset();
    await FileSystem.createFile(`${backing.uri}${name}`).remove({ idempotent: true });
  });

  const root = setupCacheRoot("harness-share-failstream");
  let good: File;

  beforeAll(async () => {
    good = root.createFile("good.txt");
    await good.writeText(FIRST_TEXT);
  });

  it("keeps the read error primary, presents nothing and removes the whole batch", async () => {
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    const before = await batchIds();

    const result = await share([good, streamed]);

    expect(result.outcome).toBe("ioError");
    expect(result.message).not.toContain("Injected");
    expect(result.message).not.toContain("share cleanup");
    expect(result.settlements).toBe(1);
    expect(SharingTestHooks.shareCleanupAttempts).toBe(1);
    expect(SharingTestHooks.shareCleanupFailures).toBe(0);
    await waitUntil(async () => (await newBatches(before)).length === 0, 5000);
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(SharingTestHooks.sharePresentationAttempts).toBe(0);
    expect(await good.text()).toBe(FIRST_TEXT);
  });
});

// SH10: the seams only the iOS presentation path arms, checked from Android.

describe("SharingTestHooks one-shot faults", () => {
  setupBalancedLifetimeCheck();

  it("Android: the iOS-only Open In refusal and activity-error seams throw unsupportedScheme and never arm", () => {
    expect(codeOfSync(() => SharingTestHooks.failNextOpenInPresentation())).toBe(
      "unsupportedScheme",
    );
    expect(codeOfSync(() => SharingTestHooks.failNextActivityCompletion())).toBe(
      "unsupportedScheme",
    );
    expect(SharingTestHooks.openInPresentationFailureArmed).toBe(false);
    expect(SharingTestHooks.activityCompletionFailureArmed).toBe(false);
  });
});
