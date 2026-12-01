import { Platform } from "react-native";
import { afterAll, beforeAll, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";

import { NetworkTestHooks } from "../../../test-hooks/testing";
import { rejection, setupCacheRoot } from "../harnessSupport";
import { backgroundId } from "./backgroundDownloadSupport";
import { pattern, snapshots, uploadRequests, uploadSummary } from "./backgroundUploadSupport";
import { BASE, recordId } from "./networkHarnessSupport";

/**
 * A device without background uploads: Android below API 34. On such a device these tests run
 * as they are and prove the real thing. Everywhere else a test hook flips the same check the
 * API level decides, so the same facts hold.
 */
const BELOW_API_34 = Platform.OS === "android" && Platform.Version < 34;

describe("Background uploads on a device without support", () => {
  const root = setupCacheRoot("harness-background-upload-unsupported");

  beforeAll(async () => {
    await NetworkTestHooks.resetBackgroundUploads();

    if (!BELOW_API_34) {
      NetworkTestHooks.setBackgroundUploadsUnsupported(true);
    }
  });

  afterAll(async () => {
    await NetworkTestHooks.resetBackgroundUploads();
  });

  it("reports no support", () => {
    expect(Network.supportsBackgroundUploads).toBe(false);
  });

  it("rejects a start unsupported, sends nothing and leaves no record", async () => {
    const file = FileSystem.createFile(`${root.uri}start.bin`);
    await file.writeBytes(pattern(100, 1));
    const record = recordId("unsupported-upload");

    const error = await rejection(
      Network.backgroundUpload(file, `${BASE}/upload?record=${record}`, {
        id: backgroundId("unsupported"),
      }),
    );

    expect(error.code).toBe("unsupported");
    expect(await uploadRequests(record)).toEqual([]);
    expect(await Network.pendingBackgroundUploads()).toEqual([]);
    expect(await snapshots()).toBe(0);
  });

  it("lists no records", async () => {
    expect(await Network.pendingBackgroundUploads()).toEqual([]);
  });

  it("rejects an attach notFound", async () => {
    const error = await rejection(Network.attachBackgroundUpload(backgroundId("unsupported")));
    expect(error.code).toBe("notFound");
  });

  it("still uploads in the foreground", async () => {
    const file = FileSystem.createFile(`${root.uri}foreground.bin`);
    await file.writeBytes(pattern(70_000, 2));
    const record = recordId("unsupported-foreground");
    const result = await Network.upload(file, `${BASE}/upload?record=${record}`);
    expect(result.status).toBe(200);
    expect((await uploadSummary(record)).sha256).toBe(await file.hash("sha256"));
  });
});
