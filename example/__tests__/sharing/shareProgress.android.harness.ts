import { afterEach, beforeAll, describe, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

import { setupCacheRoot } from "../harnessSupport";
import { declinedAtPresentation, parkedBeforePresentation } from "./shareProgressHarnessSupport";
import type { Batch } from "./shareProgressHarnessSupport";
import { setupBalancedLifetimeCheck } from "./sharingLifetimeSupport";

/**
 * Bundled asset `Hello from the app bundle.` (26 bytes). `SharingSource.kt` never probes an
 * asset's size, so a batch holding it has no byte total.
 */
const UNKNOWN_ASSET = { uri: "asset:///harness/hello.txt", name: "hello.txt", size: 26 } as const;

const ZERO_NAME = "progress-zero.txt";

describe("AS-7 / SH9: batch totals and the complete report without a share sheet", () => {
  setupBalancedLifetimeCheck();

  const root = setupCacheRoot("harness-share-progress-unknown");
  let zero: File;

  beforeAll(async () => {
    SharingTestHooks.reset();
    zero = root.createFile(ZERO_NAME);
    await zero.writeText("");
  });

  afterEach(() => {
    SharingTestHooks.reset();
  });

  const unknown = (): Batch => ({
    files: [FileSystem.createFile(UNKNOWN_ASSET.uri), zero],
    names: [UNKNOWN_ASSET.name, ZERO_NAME],
    expected: { files: 2, bytes: UNKNOWN_ASSET.size, totalBytes: undefined },
  });

  it("AS-7 unknown total (Android): the bundled asset plus the zero-byte file keep totalBytes undefined with totalFiles 2 at the pre-presentation hold; abort settles once and nothing is presented", async () => {
    await parkedBeforePresentation(unknown());
  });

  it("AS-7 unknown total (Android): the complete report (26 bytes, 2 files, totalBytes undefined) arrives before the declined presentation and no later event changes it", async () => {
    await declinedAtPresentation(unknown());
  });
});
