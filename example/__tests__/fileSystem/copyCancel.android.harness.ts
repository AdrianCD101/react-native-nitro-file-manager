import { describe, expect, it } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";
import { cancelCopy } from "./copyCancelHarnessSupport";

describe("Copy cancellation on Android sources", () => {
  const content = setupCacheRoot("harness-content");
  const saf = setupCacheRoot("harness-saf");
  const targets = setupCacheRoot("harness-copy-source-targets");

  it("cancels and retries a compressed asset", async () => {
    const source = FileSystem.createFile("asset:///harness/hello.txt");
    const target = FileSystem.createFile(`${targets.uri}asset.txt`);
    await cancelCopy(source, target);
    expect(await target.text()).toBe(await source.text());
  });

  it("cancels and retries regular and pipe provider documents", async () => {
    for (const name of ["copy-request.txt", "pipe-copy-request.txt"]) {
      await content.createFile(name).writeText("provider contents");
      const source = FileSystem.createFile(`content://com.nitrofilemanagerexample.harness/${name}`);
      const target = FileSystem.createFile(`${targets.uri}${name}`);
      await cancelCopy(source, target);
      expect(await target.text()).toBe("provider contents");
    }
  });

  it("cancels and retries a SAF tree and its listed file", async () => {
    const nested = saf.createDirectory("copy-request");
    await nested.createFile("large.txt").writeText("saf contents".repeat(10_000));

    const source = FileSystem.createDirectory(
      "content://com.nitrofilemanagerexample.documents/tree/root/document/root%2Fcopy-request",
    );

    const target = FileSystem.createDirectory(`${targets.uri}tree/`);
    await cancelCopy(source, target);
    expect(await FileSystem.createFile(`${target.uri}large.txt`).text()).toBe(
      "saf contents".repeat(10_000),
    );
    const listed = (await source.list())[0];

    if (listed === undefined) {
      throw new Error("Missing listed SAF file");
    }

    const fileTarget = FileSystem.createFile(`${targets.uri}listed.txt`);
    await cancelCopy(listed, fileTarget);
    expect(await fileTarget.text()).toBe("saf contents".repeat(10_000));
  });
});
