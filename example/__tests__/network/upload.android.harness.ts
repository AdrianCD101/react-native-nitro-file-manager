import { describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type { UploadResult } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { UploadSummarySchema } from "./fixtureServerSchemas";
import type { UploadSummary } from "./fixtureServerSchemas";
import { BASE } from "./networkHarnessSupport";

/** Larger than one 64 KiB chunk. */
const SIZE = 70_000;

function summaryOf(result: UploadResult): UploadSummary {
  return parse(UploadSummarySchema, JSON.parse(result.body));
}

describe("Uploads from Android content and asset sources", () => {
  it("uploads a content:// document", async () => {
    // The content backend suites create and remove this folder themselves and reject an
    // existing one, so leave it exactly as found.
    const backing = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);
    const created = !backing.exists;

    if (created) {
      backing.create();
    }

    const name = `upload-${Date.now()}.bin`;
    const bytes = new Uint8Array(SIZE).map((_, index) => (index * 31 + 9) & 0xff);
    await FileSystem.createFile(`${backing.uri}${name}`).writeBytes(bytes);
    const document = FileSystem.createFile(`content://com.nitrofilemanagerexample.harness/${name}`);

    try {
      const summary = summaryOf(
        await Network.upload(document, `${BASE}/upload`, { body: { type: "multipart" } }),
      );

      expect(summary.parts?.[0]?.size).toBe(SIZE);
      expect(summary.parts?.[0]?.sha256).toBe(await document.hash("sha256"));
      expect(summary.parts?.[0]?.filename).toBe(document.basename);
    } finally {
      if (created) {
        await backing.remove({ idempotent: true });
      } else {
        await FileSystem.createFile(`${backing.uri}${name}`).remove({ idempotent: true });
      }
    }
  });

  it("uploads an asset:// file", async () => {
    const asset = FileSystem.createFile("asset:///harness/hello.txt");
    const summary = summaryOf(await Network.upload(asset, `${BASE}/upload`));
    expect(summary.size).toBeGreaterThan(0);
    expect(summary.sha256).toBe(await asset.hash("sha256"));
  });
});
