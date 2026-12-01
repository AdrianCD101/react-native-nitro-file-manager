import { Platform } from "react-native";
import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { backgroundId } from "./backgroundDownloadSupport";
import { BASE, expectFixture, recordId, recorded } from "./networkHarnessSupport";

/**
 * A device without background downloads: Android below API 34. On such a device these tests
 * run as they are and prove the real thing, including that the app loads at all with the job
 * service in its manifest. Everywhere else a test hook flips the same check the API level
 * decides, so the same four facts hold.
 */
const BELOW_API_34 = Platform.OS === "android" && Platform.Version < 34;

describe("Background downloads on a device without support", () => {
  const root = setupCacheRoot("harness-background-unsupported");

  beforeAll(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();

    if (!BELOW_API_34) {
      NetworkTestHooks.setBackgroundDownloadsUnsupported(true);
    }
  });

  afterAll(async () => {
    await NetworkTestHooks.resetBackgroundDownloads();
  });

  it("reports no support", () => {
    expect(Network.supportsBackgroundDownloads).toBe(false);
  });

  it("rejects a start unsupported, sends nothing and leaves no record", async () => {
    const destination = FileSystem.createFile(`${root.uri}start.bin`);
    const record = recordId("unsupported");

    const error = await rejection(
      Network.backgroundDownload(`${BASE}/fixture/100?record=${record}`, destination, {
        id: backgroundId("unsupported"),
      }),
    );

    expect(error.code).toBe("unsupported");
    expect(destination.exists).toBe(false);
    expect(await recorded(record)).toEqual([]);
    expect(await Network.pendingBackgroundDownloads()).toEqual([]);
  });

  it("lists no records", async () => {
    expect(await Network.pendingBackgroundDownloads()).toEqual([]);
  });

  it("rejects an attach notFound", async () => {
    const error = await rejection(Network.attachBackgroundDownload(backgroundId("unsupported")));
    expect(error.code).toBe("notFound");
  });

  it("still downloads in the foreground", async () => {
    const destination = FileSystem.createFile(`${root.uri}foreground.bin`);
    await Network.download(`${BASE}/fixture/70000`, destination);
    await expectFixture(destination, 70_000);
  });
});
