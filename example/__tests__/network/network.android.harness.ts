import { beforeEach, describe, expect, it } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { BASE, expectFixture, namesIn, partialsIn, stopTransfer } from "./networkHarnessSupport";

const TREE = "content://com.nitrofilemanagerexample.documents/tree/root";

const SIZE = 2 * 1024 * 1024;

/** Larger than one 64 KiB chunk. */
const SMALL_SIZE = 70_000;

/** A document in the tree that does not exist yet. */
function treeFile(name: string) {
  return FileSystem.createFile(`${TREE}/document/root%2F${encodeURIComponent(name)}`);
}

describe("Downloads into an Android picked folder", () => {
  const backing = setupCacheRoot("harness-saf");
  const tree = FileSystem.createDirectory(TREE);

  beforeEach(async () => {
    for (const entry of await backing.list()) {
      await entry.remove();
    }
  });

  it("downloads into the folder under the reply's name", async () => {
    const file = await Network.download(`${BASE}/fixture/${SIZE}/report.bin`, tree);
    expect(file.basename).toBe("report.bin");
    await expectFixture(file, SIZE);
    expect(await namesIn(tree)).toEqual(["report.bin"]);
  });

  it("downloads to a File in the folder", async () => {
    const target = treeFile("exact.bin");
    await Network.download(`${BASE}/fixture/${SMALL_SIZE}`, target);
    await expectFixture(treeFile(target.basename), SMALL_SIZE);
    expect(await namesIn(tree)).toEqual(["exact.bin"]);
  });

  it("leaves no new document after an abort", async () => {
    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, treeFile("aborted.bin"), { signal }),
    );

    expect(error.code).toBe("cancelled");
    expect(await namesIn(tree)).toEqual([]);
  });

  it("keeps the old document after an aborted overwrite, then replaces it", async () => {
    const target = tree.createFile("target.txt");
    await target.writeText("old contents");

    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, target, { overwrite: true, signal }),
    );

    expect(error.code).toBe("cancelled");
    expect(await target.text()).toBe("old contents");
    expect(await namesIn(tree)).toEqual(["target.txt"]);
    await Network.download(`${BASE}/fixture/${SIZE}`, target, { overwrite: true });
    await expectFixture(treeFile(target.basename), SIZE);
    expect(await namesIn(tree)).toEqual(["target.txt"]);
  });

  it("rejects alreadyExists without overwrite and keeps the old document", async () => {
    const target = tree.createFile("target.txt");
    await target.writeText("old contents");
    const error = await rejection(Network.download(`${BASE}/fixture/100`, target));
    expect(error.code).toBe("alreadyExists");
    expect(await target.text()).toBe("old contents");
    expect(await namesIn(tree)).toEqual(["target.txt"]);
  });

  it("keeps a resumable partial document and resumes it", async () => {
    const target = treeFile("resumed.bin");

    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, target, { resumable: true, signal }),
    );

    expect(error.code).toBe("cancelled");
    expect((await partialsIn(tree)).length).toBe(1);
    await Network.resumeDownload(error.resumeData ?? "");
    await expectFixture(treeFile(target.basename), SIZE);
    expect(await namesIn(tree)).toEqual(["resumed.bin"]);
  });

  it("discards a partial document", async () => {
    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, treeFile("discarded.bin"), {
        resumable: true,
        signal,
      }),
    );

    await Network.discardResumeData(error.resumeData ?? "");
    expect(await namesIn(tree)).toEqual([]);
  });
});
