import { describe, expect, it, waitUntil } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { Directory } from "react-native-nitro-file-manager";

import { code, setupCacheRoot } from "../harnessSupport";
import { cancelAndRetryHash } from "./hashCancelHarnessSupport";

const SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("Hash cancellation on Android sources", () => {
  const content = setupCacheRoot("harness-content");
  const saf = setupCacheRoot("harness-saf");

  it("cancels and retries a compressed asset", async () => {
    await cancelAndRetryHash(
      FileSystem.createFile("asset:///harness/hello.txt"),
      "1ee1e615be2132c1244b975033b594bd087805b4a2fa9a45c279ddf0804a6718",
    );
  });

  it("cancels and retries regular and pipe provider documents", async () => {
    for (const name of ["hash-request.txt", "pipe-hash-request.txt"]) {
      await content.createFile(name).writeText("abc");
      const file = FileSystem.createFile(`content://com.nitrofilemanagerexample.harness/${name}`);
      await cancelAndRetryHash(file, SHA256);
    }
  });

  it("cancels and retries a SAF document and a listed SAF file", async () => {
    await saf.createFile("hash-request.txt").writeText("abc");

    const tree = FileSystem.createDirectory(
      "content://com.nitrofilemanagerexample.documents/tree/root",
    );

    const file = FileSystem.createFile(
      "content://com.nitrofilemanagerexample.documents/tree/root/document/root%2Fhash-request.txt",
    );

    await cancelAndRetryHash(file, SHA256);
    const listed = (await tree.list()).find((entry) => entry.basename === file.basename);

    if (listed === undefined || listed.isDirectory) {
      throw new Error("Missing listed file");
    }

    expect(await listed.hash("sha256")).toBe(SHA256);
    await cancelAndRetryHash(listed, SHA256);
  });
});

type DocumentBackend = "tree" | "document";

type OpenFailure = "cancelled" | "ioerror";

/** The provider logs arrival and cancellation, so this check never depends on read speed. */
async function cancelCloudOpen(
  backing: Directory,
  backend: DocumentBackend,
  failure: OpenFailure,
): Promise<void> {
  const events = FileSystem.createFile(`${FileSystem.cacheDirectory}harness-slow-open/events.txt`);
  const name = `slowopen-${failure}-${backend}.txt`;
  await backing.createFile(name).writeText("abc");
  const document = encodeURIComponent(`root/${name}`);
  const prefix = backend === "tree" ? "tree/root/" : "";

  const file = FileSystem.createFile(
    `content://com.nitrofilemanagerexample.documents/${prefix}document/${document}`,
  );

  // Bare-document construction may inspect a descriptor; observe only this hash's open.
  await events.remove({ idempotent: true });
  const controller = new AbortController();
  const pending = code(file.hash("sha256", { signal: controller.signal }));

  try {
    await waitUntil(
      async () => events.exists && (await events.text()).includes(`open\t${name}\t`),
      10_000,
    );
    expect(await events.text()).toContain(`open\t${name}\tsignal`);
    controller.abort();
    await waitUntil(async () => (await events.text()).includes(`cancelled\t${name}`), 3000);
    expect(await pending).toBe("cancelled");
    expect(await events.text()).not.toContain(`served\t${name}`);
    expect(await FileSystem.createFile(`${backing.uri}${name}`).hash("sha256")).toBe(SHA256);
  } finally {
    controller.abort();
    await pending;
    await events.remove({ idempotent: true });
  }
}

describe("Hash cancellation during a cloud document open", () => {
  const backing = setupCacheRoot("harness-saf");
  const backends: Array<DocumentBackend> = ["tree", "document"];
  const failures: Array<OpenFailure> = ["cancelled", "ioerror"];

  for (const backend of backends) {
    for (const failure of failures) {
      it(`interrupts ${backend} opens when the provider throws ${failure}`, async () => {
        await cancelCloudOpen(backing, backend, failure);
      });
    }
  }
});
