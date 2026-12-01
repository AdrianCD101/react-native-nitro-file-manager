import { describe, it, expect } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { thrown, setupCacheRoot } from "../harnessSupport";

const PROVIDER = "content://com.nitrofilemanagerexample.nitrofilemanager.fileprovider/";
const FIXTURE = "harness-content-uri-roots";

/**
 * The FileProvider's roots (ADR-0039), by the `FileSystem` directory each one maps and the name
 * it serves that directory under.
 */
const ROOTS = [
  { directory: "documentDirectory", root: "files", base: () => FileSystem.documentDirectory },
  { directory: "cacheDirectory", root: "cache", base: () => FileSystem.cacheDirectory },
  {
    directory: "externalFilesDirectory",
    root: "external_files",
    base: () => FileSystem.externalFilesDirectory,
  },
  {
    directory: "externalCacheDirectory",
    root: "external_cache",
    base: () => FileSystem.externalCacheDirectory,
  },
] as const;

/**
 * Runs `work` in a fresh `FIXTURE` directory under `base`, which must exist on this device. The
 * directory is removed first, in case an earlier run crashed, and again after `work`.
 */
async function inFixture(
  base: string | undefined,
  work: (directory: Directory) => Promise<void>,
): Promise<void> {
  if (base === undefined) {
    throw new Error("expected the base directory to be available");
  }

  const directory = FileSystem.createDirectory(`${base}${FIXTURE}/`);
  await directory.remove({ idempotent: true });
  directory.create();

  try {
    await work(directory);
  } finally {
    await directory.remove({ idempotent: true });
  }
}

/**
 * Android only: `touch` and `contentUri` reject `asset://` files, and `contentUri` keeps a
 * `content://` URI. A `file://` file in the app's files, cache, external files or external cache
 * directory maps to this library's FileProvider; one anywhere else throws `invalidArgument`.
 */
describe("housekeeping", () => {
  const root = setupCacheRoot("harness-housekeeping-android");

  describe("touch", () => {
    it("throws unsupportedScheme for an asset", () => {
      const asset = FileSystem.createFile("asset:///harness/hello.txt");
      expect(thrown(() => asset.touch()).code).toBe("unsupportedScheme");
    });
  });

  describe("contentUri", () => {
    it("returns a URI this library can read back", async () => {
      const file = root.createFile("shared.txt");
      await file.writeText("shared contents");
      const uri = file.contentUri();

      expect(uri.startsWith("content://")).toBe(true);
      expect(uri).toContain(".nitrofilemanager.fileprovider/");
      const viaProvider = FileSystem.createFile(uri);
      expect(await viaProvider.text()).toBe("shared contents");
      expect(viaProvider.size).toBe(15);
    });

    it("returns a content:// file unchanged and rejects assets", async () => {
      const file = root.createFile("provided.txt");
      await file.writeText("x");
      const provided = FileSystem.createFile(file.contentUri());
      expect(provided.contentUri()).toBe(provided.uri);
      const asset = FileSystem.createFile("asset:///harness/hello.txt");
      expect(thrown(() => asset.contentUri()).code).toBe("unsupportedScheme");
    });

    for (const { directory, root: name, base } of ROOTS) {
      it(`serves a file in ${directory} under its ${name} root`, async () => {
        await inFixture(base(), async (fixture) => {
          const file = fixture.createFile("served.txt");
          await file.writeText(`served from ${name}`);
          const uri = file.contentUri();

          expect(uri).toBe(`${PROVIDER}${name}/${FIXTURE}/served.txt`);
          expect(await FileSystem.createFile(uri).text()).toBe(`served from ${name}`);
        });
      });
    }

    it("throws invalidArgument for an existing file in noBackupDirectory, which no root covers", async () => {
      await inFixture(FileSystem.noBackupDirectory, async (fixture) => {
        const file = fixture.createFile("held.txt");
        await file.writeText("stays put");

        const error = thrown(() => file.contentUri());
        expect(error.code).toBe("invalidArgument");
        // FileProvider's own refusal names the file; the code alone could come from elsewhere.
        expect(error.message).toContain(`${FIXTURE}/held.txt`);
        expect(await file.text()).toBe("stays put");
      });
    });
  });
});
