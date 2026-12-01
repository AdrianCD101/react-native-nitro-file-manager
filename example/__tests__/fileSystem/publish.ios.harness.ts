import { describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { FileSystemTestHooks } from "../../../test-hooks/testing";
import { setupCacheRoot } from "../harnessSupport";
import { CONTENT } from "./publishHarnessSupport";

describe("iOS publish staging", () => {
  const root = setupCacheRoot("harness-publish-staging");

  it("keeps an iOS copy hidden while held and resolves a clash created before release", async () => {
    const source = root.createFile("hidden-source.txt");
    await source.writeText(CONTENT.repeat(8000));
    const folder = "harness-publish-hidden";
    const destination = FileSystem.createDirectory(`${FileSystem.documentDirectory}${folder}/`);
    await destination.remove({ idempotent: true });
    destination.create();
    const existing = FileSystem.createFile(`${destination.uri}report.txt`);
    FileSystemTestHooks.holdNextPublish(10_000);
    let copy: File | undefined;

    const pending = FileSystem.publish(source, { name: "report.txt", folder }).then((file) => {
      copy = file;

      return file;
    });

    try {
      await FileSystemTestHooks.awaitPublishHold(10_000);
      expect(await destination.list()).toHaveLength(0);
      await existing.writeText("Created while the publish was held.\n");
      FileSystemTestHooks.releasePublishHold();
      expect((await pending).basename).toBe("report (1).txt");
      expect(await copy?.text()).toBe(CONTENT.repeat(8000));
      expect(await existing.text()).toBe("Created while the publish was held.\n");
    } finally {
      FileSystemTestHooks.releasePublishHold();
      await pending;
      await copy?.remove({ idempotent: true });
      await destination.remove({ idempotent: true });
    }
  });
});

describe("Publish copies", () => {
  const root = setupCacheRoot("harness-publish-ios");

  it("rejects a symlinked iOS folder without writing outside Documents", async () => {
    const source = root.createFile("symlink-source.txt");
    await source.writeText(CONTENT);
    const folder = FileSystemTestHooks.preparePublishFolderSymlink();
    const target = FileSystem.createDirectory(`${FileSystem.cacheDirectory}${folder}/`);
    let accidental: File | undefined;

    try {
      const pending = FileSystem.publish(source, { folder }).then((file) => {
        accidental = file;

        return file;
      });

      await expect(pending).rejects.toMatchObject({ code: "invalidPath" });
      expect(await target.list()).toHaveLength(0);
      expect(await source.text()).toBe(CONTENT);
    } finally {
      await accidental?.remove({ idempotent: true });
      FileSystemTestHooks.removePublishFolderSymlink();
    }
  });

  it("names each missing iOS host key, consumes the seam once, and writes nothing", async () => {
    const source = root.createFile("missing-key.txt");
    await source.writeText(CONTENT);

    for (const key of ["UIFileSharingEnabled", "LSSupportsOpeningDocumentsInPlace"] as const) {
      FileSystemTestHooks.missingPublishHostKey(key);
      const publishing = FileSystem.publish(source);
      await expect(publishing).rejects.toMatchObject({ code: "permissionDenied" });
      await expect(publishing).rejects.toThrow(key);
      let copy: File | undefined;

      try {
        copy = await FileSystem.publish(source);
        expect(copy.basename).toBe("missing-key.txt");
      } finally {
        await copy?.remove({ idempotent: true });
      }
    }
  });
});
