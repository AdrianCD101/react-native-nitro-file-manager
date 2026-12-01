import { PermissionsAndroid } from "react-native";
import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import { backgroundId, recordOf } from "./backgroundDownloadSupport";
import { BASE, expectFixture } from "./networkHarnessSupport";

const SIZE = 2 * 1024 * 1024;

/**
 * Google's documentation does not say whether a user-initiated data transfer job runs while
 * the app may not post notifications, so this test settles it. It has no fallback: it fails
 * unless the permission is denied when it runs. Revoke it before the run, which also ends
 * the app's process:
 *
 *   adb shell pm revoke com.nitrofilemanagerexample android.permission.POST_NOTIFICATIONS
 */
describe("Background downloads with the notification permission denied (Android)", () => {
  const root = setupCacheRoot("harness-background-denied");

  beforeAll(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  afterAll(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  it("completes a background download while the app may not post notifications", async () => {
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(false);
    const destination = FileSystem.createFile(`${root.uri}denied.bin`);
    const id = backgroundId("denied");

    const file = await Network.backgroundDownload(`${BASE}/fixture/${SIZE}?slow=10`, destination, {
      id,
    });

    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await recordOf(id)).toBeUndefined();
    // Still denied: nothing granted it on the way.
    expect(await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS")).toBe(false);
  });
});
