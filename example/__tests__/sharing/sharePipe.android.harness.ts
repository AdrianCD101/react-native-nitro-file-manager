import { afterAll, beforeAll, describe, expect, it, waitUntil } from "react-native-harness";
import { FileSystem, FileSystemError, Sharing } from "react-native-nitro-file-manager";
import type { ShareProgress } from "react-native-nitro-file-manager";
import { PickerTestHooks, SharingTestHooks } from "react-native-nitro-file-manager/src/testing";

// SH3 provider pipe with unknown size (Android). HarnessContentProvider reports no
// OpenableColumns.SIZE for `pipe-` names and serves their bytes through a pipe, like a mail
// or cloud provider. The share is parked before presentation so no sheet appears, and the
// prepared copy is read from the staging directory. iOS has no pipe provider (ambiguity 8).
// Test sources stay ASCII only.

const PIPE_TEXT = "SH3 pipe source: bytes arrive through a pipe with no size\n";

const PIPE_NAME = "pipe-sh3-stream.txt";

const HOLD_TIMEOUT = 30_000;

describe("Sharing a pipe-backed content source of unknown length (Android provider)", () => {
  const backing = FileSystem.createDirectory(`${FileSystem.cacheDirectory}harness-content/`);

  const streamed = FileSystem.createFile(
    `content://com.nitrofilemanagerexample.harness/${PIPE_NAME}`,
  );

  beforeAll(async () => {
    SharingTestHooks.reset();

    if (!backing.exists) {
      backing.create();
    }

    await FileSystem.createFile(`${backing.uri}${PIPE_NAME}`).writeText(PIPE_TEXT);
  });

  afterAll(async () => {
    SharingTestHooks.reset();
    await FileSystem.createFile(`${backing.uri}${PIPE_NAME}`).remove({ idempotent: true });
  });

  it("reports no size for the source and streams its bytes", async () => {
    expect(streamed.exists).toBe(true);
    expect(streamed.size).toBeUndefined();
    expect(await streamed.text()).toBe(PIPE_TEXT);
  });

  it("prepares a whole copy in the background, leaves totalBytes undefined and keeps the source", async () => {
    const sourceHash = await streamed.hash("sha256");
    const events: Array<ShareProgress> = [];
    const controller = new AbortController();
    let settlements = 0;
    let outcome = "";

    SharingTestHooks.holdNextShare("before-presentation", HOLD_TIMEOUT);

    const call = Date.now();

    const pending = Sharing.share(streamed, {
      signal: controller.signal,
      onProgress: (progress) => {
        events.push(progress);
      },
    });

    // The call returns its promise at once; preparation runs off the JS thread.
    expect(pending).toBeInstanceOf(Promise);
    expect(Date.now() - call).toBeLessThan(250);

    const settled = pending.then(
      () => {
        settlements += 1;
        outcome = "fulfilled";
      },
      (cause: unknown) => {
        settlements += 1;
        outcome = cause instanceof FileSystemError ? cause.code : String(cause);
      },
    );

    let id = "";

    try {
      const held = await SharingTestHooks.awaitHold(10_000);
      expect(held.stage).toBe("before-presentation");
      id = held.batchId ?? "";
      expect(id.length).toBeGreaterThan(0);

      const record = (await SharingTestHooks.listBatches()).find((batch) => batch.id === id);
      expect(record?.state).toBe("armed");
      expect(record?.itemCount).toBe(1);

      const copy = FileSystem.createFile(
        `${SharingTestHooks.stagingDirectory}${id}/0/${PIPE_NAME}`,
      );

      expect(copy.exists).toBe(true);
      expect(copy.size).toBe(PIPE_TEXT.length);
      expect(await copy.text()).toBe(PIPE_TEXT);
      expect(await copy.hash("sha256")).toBe(sourceHash);

      // The final progress report is emitted after this hold stage, so it is read by the
      // SharingProgressChecks unknown-pipe driver. Any early event must already say unknown.
      for (const event of events) {
        expect(event.totalBytes).toBeUndefined();
        expect(event.totalFiles).toBe(1);
        expect(event.bytesCopied).toBeLessThanOrEqual(PIPE_TEXT.length);
      }

      controller.abort();
      await settled;
      expect(outcome).toBe("cancelled");
    } finally {
      // An abort before the release keeps a failed assertion from presenting the sheet.
      controller.abort();
      SharingTestHooks.releaseHold();
    }

    expect(settlements).toBe(1);
    await waitUntil(
      async () => (await SharingTestHooks.listBatches()).every((batch) => batch.id !== id),
      5000,
    );
    await waitUntil(async () => !(await PickerTestHooks.hasPresentation()), 2000);
    expect(await streamed.hash("sha256")).toBe(sourceHash);
    expect(await streamed.text()).toBe(PIPE_TEXT);
  });
});
