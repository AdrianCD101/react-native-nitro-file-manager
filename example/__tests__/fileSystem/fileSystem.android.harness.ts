import { describe, expect, it, waitUntil } from "react-native-harness";
import { FileSystem, Paths } from "react-native-nitro-file-manager";

import { code, setupCacheRoot } from "../harnessSupport";
import {
  expectFinalUpdate,
  expectNothingAfterSettle,
  expectThrottledUpdates,
  observeHash,
} from "./byteProgressHarnessSupport";
import { NAMES, setupUnicodeRoot } from "./unicodeHarnessSupport";

/**
 * Android-only fileSystem subjects with one test each. They share one app launch (ADR 0019);
 * each keeps its own describe and setup.
 */

describe("Copy cancellation during a cloud document open", () => {
  const backing = setupCacheRoot("harness-saf");
  const local = setupCacheRoot("harness-copy-cloud");

  for (const backend of ["document", "tree"]) {
    for (const failure of ["cancelled", "ioerror"]) {
      it(`interrupts a stalled ${backend} source reporting ${failure}`, async () => {
        const name = `slowopen-${failure}-${backend}.txt`;
        await backing.createFile(name).writeText("cloud contents");
        const prefix = backend === "tree" ? "tree/root/" : "";

        const source = FileSystem.createFile(
          `content://com.nitrofilemanagerexample.documents/${prefix}document/${encodeURIComponent(`root/${name}`)}`,
        );

        const target = FileSystem.createFile(`${local.uri}copy.txt`);
        await target.remove({ idempotent: true });

        const events = FileSystem.createFile(
          `${FileSystem.cacheDirectory}harness-slow-open/events.txt`,
        );

        await events.remove({ idempotent: true });
        const controller = new AbortController();
        const pending = code(source.copy(target, { signal: controller.signal }));

        try {
          await waitUntil(
            async () => events.exists && (await events.text()).includes(`open\t${name}\t`),
            10_000,
          );
          controller.abort();
          await waitUntil(async () => (await events.text()).includes(`cancelled\t${name}`), 3000);
          expect(await pending).toBe("cancelled");
          expect(await events.text()).toContain(`open\t${name}\tsignal`);
          expect(await events.text()).not.toContain(`served\t${name}`);
          expect(target.exists).toBe(false);
          expect(await FileSystem.createFile(`${backing.uri}${name}`).text()).toBe(
            "cloud contents",
          );
        } finally {
          controller.abort();
          await pending;
          await events.remove({ idempotent: true });
          await FileSystem.createFile(`${backing.uri}${name}`).remove();
        }
      });
    }
  }
});

/** Android: a compressed asset and a provider document served through a pipe have no known size. */
describe("Hash progress with an unknown size", () => {
  const content = setupCacheRoot("harness-content");

  it("reports no totalBytes, then a final update with every byte read", async () => {
    await content.createFile("pipe-hash-progress.txt").writeText("abc");

    const sources = [
      {
        file: FileSystem.createFile("asset:///harness/hello.txt"),
        size: 26,
        digest: "1ee1e615be2132c1244b975033b594bd087805b4a2fa9a45c279ddf0804a6718",
      },
      {
        file: FileSystem.createFile(
          "content://com.nitrofilemanagerexample.harness/pipe-hash-progress.txt",
        ),
        size: 3,
        digest: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      },
    ];

    for (const { file, size, digest } of sources) {
      const observed = observeHash(file);
      expect(await observed.result).toBe(digest);
      expectThrottledUpdates(observed, size, undefined);
      expectFinalUpdate(observed, size);
      await expectNothingAfterSettle(observed, file);
    }
  });
});

/** Android: ext4 compares name bytes, so the NFC and NFD spellings of a name are two files. */
describe("Unicode paths", () => {
  const { nextDirectory } = setupUnicodeRoot();

  it("treats NFC and NFD spellings as the platform filesystem does", async () => {
    const directory = nextDirectory();
    const nfc = directory.createFile(NAMES.latinNfc);
    await nfc.writeText("composed");
    const nfd = FileSystem.createFile(Paths.join(directory, NAMES.latinNfd));
    expect(nfd.exists).toBe(false);
    nfd.create();
    await nfd.writeText("decomposed");
    expect(await nfc.text()).toBe("composed");
    const listed = await directory.list();
    expect(listed.map((entry) => entry.basename).sort()).toEqual(
      [NAMES.latinNfc, NAMES.latinNfd].sort(),
    );
  });
});
