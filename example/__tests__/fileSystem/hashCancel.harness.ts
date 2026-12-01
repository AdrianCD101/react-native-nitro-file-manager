import { Platform } from "react-native";
import { describe, expect, it } from "react-native-harness";
import { FileSystem, Picker } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";
import { NitroModules } from "react-native-nitro-modules";

import { nativeEntryOf } from "../../../src/internal/nativeEntries";
import { nativeFileOf } from "../../../src/internal/nativeFiles";
import type { FileSystemFactory as FactorySpec } from "../../../src/specs/FileSystemFactory.nitro";
import { FileSystemTestHooks, PickerTestHooks } from "../../../test-hooks/testing";
import { code, setupCacheRoot } from "../harnessSupport";
import { cancelAndRetryHash } from "./hashCancelHarnessSupport";

const LARGE_SHA256 = "cf64a9f6d9d0ccf4c87cd1257a925f4e9c5b65bb5e2d5ecf87dd7a69232e78c6";

const SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("Hash cancellation", () => {
  const root = setupCacheRoot("harness-hash-cancel");

  it("stops at the first-step hold and can hash the same file immediately afterwards", async () => {
    const file = root.createFile("held.txt");
    await file.writeText("abc".repeat(30_000));
    await cancelAndRetryHash(file, LARGE_SHA256);
    const listed = (await root.list()).find((entry) => entry.basename === file.basename);

    if (listed === undefined || listed.isDirectory) {
      throw new Error("Missing listed file");
    }

    await cancelAndRetryHash(listed, LARGE_SHA256);
  });

  it("cancels and retries a bundled file", async () => {
    await cancelAndRetryHash(
      FileSystem.createFile(`${FileSystem.bundleDirectory}publish-fixture.txt`),
      "c9017e6a8e68f9cc70389b43e9feb4f0685791a0a35e1aa0ec48059f64540d12",
    );
  });

  it("rejects reuse of a native operation before reopening its source", async () => {
    const file = root.createFile("reuse.txt");
    await file.writeText("abc");
    const factory = NitroModules.createHybridObject<FactorySpec>("FileSystemFactory");
    const operation = factory.createRequestOperation();
    expect(await nativeFileOf(file).hash("sha256", operation)).toBe(SHA256);
    operation.cancel();
    await file.remove();
    expect(await code(nativeFileOf(file).hash("sha256", operation))).toBe("invalidArgument");
  });

  it("keeps Publish and request holds independent", async () => {
    const file = root.createFile("independent-holds.txt");
    await file.writeText("abc");
    FileSystemTestHooks.holdNextPublish(10_000);
    let pending: Promise<string> | undefined;

    try {
      FileSystemTestHooks.holdNextRequest(10_000);
      pending = file.hash("sha256");
      await FileSystemTestHooks.awaitRequestHold(10_000);
      FileSystemTestHooks.releaseRequestHold();
      expect(await pending).toBe(SHA256);
      expect(await code(FileSystemTestHooks.awaitPublishHold(50))).toBe("ioError");
    } finally {
      FileSystemTestHooks.releaseRequestHold();
      FileSystemTestHooks.releasePublishHold();
      await pending;
    }
  });

  it("a held request that times out fails with ioError and the next hash runs", async () => {
    const file = root.createFile("timeout.txt");
    await file.writeText("abc");
    FileSystemTestHooks.holdNextRequest(100);

    try {
      expect(await code(file.hash("sha256"))).toBe("ioError");
      FileSystemTestHooks.releaseRequestHold();
      expect(await file.hash("sha256")).toBe(SHA256);
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }
  });

  it("reports cancelled when a held request fails after abort", async () => {
    const file = root.createFile("aborted-failure.txt");
    await file.writeText("abc");
    const controller = new AbortController();
    FileSystemTestHooks.holdNextRequest(1000);
    const pending = code(file.hash("sha256", { signal: controller.signal }));

    try {
      await FileSystemTestHooks.awaitRequestHold(10_000);
      controller.abort();
      expect(await pending).toBe("cancelled");
    } finally {
      FileSystemTestHooks.releaseRequestHold();
      await pending;
    }
  });

  it("waits for a request to reach the barrier and releases an unused arm", async () => {
    FileSystemTestHooks.holdNextRequest(10_000);

    try {
      expect(await code(FileSystemTestHooks.awaitRequestHold(50))).toBe("ioError");
    } finally {
      FileSystemTestHooks.releaseRequestHold();
    }

    expect(await code(FileSystemTestHooks.awaitRequestHold(50))).toBe("invalidArgument");
  });

  it("keeps a finished hash after abort, including listed files and empty files", async () => {
    const file = root.createFile("finished.txt");
    await file.writeText("abc");
    const controller = new AbortController();
    const result = await file.hash("sha256", { signal: controller.signal });
    controller.abort();
    expect(result).toBe(SHA256);
    const listed = (await root.list()).find((entry) => entry.basename === file.basename);

    if (listed === undefined || listed.isDirectory) {
      throw new Error("Missing listed file");
    }

    const listedController = new AbortController();
    const listedResult = await listed.hash("sha256", { signal: listedController.signal });
    listedController.abort();
    expect(listedResult).toBe(SHA256);
    await file.writeText("");
    const emptyController = new AbortController();
    const emptyResult = await file.hash("sha256", { signal: emptyController.signal });
    emptyController.abort();
    expect(emptyResult).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

const ANDROID_TREE = "content://com.nitrofilemanagerexample.documents/tree/root%2Fhash-picked";

/** iOS fixture outside app containers, as in pickerFinalRelease.harness.ts. */
function folderUri(): string {
  if (Platform.OS === "android") {
    return `${FileSystem.cacheDirectory}harness-saf/hash-picked/`;
  }

  const match = /^(file:\/\/.*\/data)\/Containers\/Data\/Application\/[^/]+\//.exec(
    FileSystem.cacheDirectory,
  );

  if (match === null) {
    throw new Error(`Unexpected cache directory ${FileSystem.cacheDirectory}`);
  }

  return `${match[1]}/tmp/nfm-hash-picked/`;
}

/** Owns the pick, saved registration, live holder and deterministic release barrier. */
async function withPickedFile(work: (file: File) => Promise<void>): Promise<void> {
  const backing = FileSystem.createDirectory(folderUri());
  const android = Platform.OS === "android";

  const uri = android
    ? `${ANDROID_TREE}/document/root%2Fhash-picked%2Fpicked.txt`
    : `${backing.uri}picked.txt`;

  let picked: File | undefined;
  let token: string | undefined;
  PickerTestHooks.reset();

  if (android) {
    PickerTestHooks.revokeGrant(ANDROID_TREE);
  }

  try {
    await backing.remove({ idempotent: true });
    backing.create({ intermediates: true });
    await backing.createFile("picked.txt").writeText("abc");
    PickerTestHooks.scriptNextSelection([uri], android);
    picked = await Picker.pickFile({ mode: "open" });

    if (picked === undefined) {
      throw new Error("Expected a picked file");
    }

    token = await Picker.persist(picked);
    await Picker.forget(token);
    token = undefined;
    await work(picked);
  } finally {
    if (picked !== undefined) {
      nativeEntryOf(picked).dispose();
    }

    if (token !== undefined) {
      await Picker.forget(token);
    }

    await PickerTestHooks.listRegistrations();

    if (android) {
      PickerTestHooks.revokeGrant(ANDROID_TREE);
    }

    expect(PickerTestHooks.grantsReleased).toBe(PickerTestHooks.grantsAcquired);
    PickerTestHooks.reset();
    await backing.remove({ idempotent: true });
  }
}

function expectLiveAccess(): void {
  expect(PickerTestHooks.grantsAcquired - PickerTestHooks.grantsReleased).toBe(1);

  if (Platform.OS === "android") {
    expect(PickerTestHooks.hasPersistedGrant(ANDROID_TREE)).toBe(true);
  }
}

describe("Hash cancellation of a picked file with live access", () => {
  it("keeps the security scope or grant through cancellation and retry, then releases it", async () => {
    await withPickedFile(async (picked) => {
      expectLiveAccess();
      await cancelAndRetryHash(picked, SHA256);
      expectLiveAccess();
    });
  });
});
