import { describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import { CONTENT, supported } from "./publishHarnessSupport";

describe("Android publish MIME types", () => {
  const root = setupCacheRoot("harness-publish-android");

  it("keeps the source MIME type when the extension agrees in another case", async () => {
    if (!supported) {
      return;
    }

    const source = root.createFile("notes-source.txt");
    await source.writeText(CONTENT);
    let copy: File | undefined;

    try {
      copy = await FileSystem.publish(source, { name: "notes.TXT" });
      expect(copy.basename).toBe("notes.TXT");
      expect(copy.type).toBe("text/plain");
      expect(await copy.text()).toBe(CONTENT);
    } finally {
      await copy?.remove({ idempotent: true });
    }
  });
});

describe("Publish copies", () => {
  it("streams pipe-served content and preserves Android MIME types including unknown fallback", async () => {
    if (!supported) {
      return;
    }

    const backing = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);

    if (!backing.exists) {
      backing.create();
    }

    for (const [name, mime] of [
      ["pipe-publish-source.pdf", "application/pdf"],
      ["pipe-publish-unknown", "application/octet-stream"],
    ]) {
      const source = backing.createFile(name);
      let copy: File | undefined;

      try {
        await source.writeText(CONTENT);

        const provided = FileSystem.createFile(
          `content://com.nitrofilemanagerexample.harness/${name}`,
        );

        expect(provided.size).toBeUndefined();
        copy = await FileSystem.publish(provided);
        expect(copy.type).toBe(mime);
        expect(await copy.text()).toBe(CONTENT);
      } finally {
        await copy?.remove({ idempotent: true });
        await source.remove({ idempotent: true });
      }
    }
  });

  it("rejects the iOS missing-host-key seam as unsupportedScheme", () => {
    for (const key of ["UIFileSharingEnabled", "LSSupportsOpeningDocumentsInPlace"] as const) {
      expect(() => FileSystemTestHooks.missingPublishHostKey(key)).toThrow("unsupportedScheme");
    }
  });
});
