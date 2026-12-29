import { Platform } from "react-native";
import { describe, expect, it, waitFor } from "react-native-harness";
import { FileSystem, Network } from "react-native-nitro-file-manager";
import type {
  ByteProgress,
  Directory,
  File,
  FileSystemError,
} from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";
import {
  abortedSignal,
  BASE,
  CALLER_HEADERS,
  digestOf,
  expectCallerHeaders,
  expectFixture,
  expectNoCallerHeaders,
  namesIn,
  OTHER_ORIGIN,
  partialsIn,
  recordId,
  recorded,
  redirectTo,
  stopTransfer,
} from "./networkHarnessSupport";

const SIZE = 2 * 1024 * 1024;

// Where the fixture server closes a connection mid-body.
const DROP_AFTER = 300_000;

async function stopResumable(
  url: string,
  destination: File | Directory,
  folder: Directory,
  overwrite = false,
): Promise<{ error: FileSystemError; resumeData: string; partial: File }> {
  const error = await stopTransfer((signal) =>
    Network.download(url, destination, { resumable: true, overwrite, signal }),
  );

  expect(error.code).toBe("cancelled");
  const resumeData = error.resumeData;
  expect(resumeData).toEqual(expect.any(String));
  const partials = await partialsIn(folder);
  expect(partials.length).toBe(1);
  const partial = partials[0];

  if (resumeData === undefined || partial === undefined) {
    throw new Error("expected resume data and one partial file");
  }

  return { error, resumeData, partial };
}

describe("Network resumable downloads", () => {
  const root = setupCacheRoot("harness-resume");
  let sequence = 0;

  function nextDirectory(): Directory {
    sequence += 1;
    const directory = root.createDirectory(`dir-${sequence}`);

    return directory;
  }

  it("keeps the partial file after an abort and resumes to a matching digest", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const id = recordId("resume");

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}?record=${id}`,
      destination,
      folder,
    );

    const kept = partial.size ?? 0;
    expect(kept).toBeGreaterThan(0);
    expect(destination.exists).toBe(false);

    const updates: Array<ByteProgress> = [];

    const file = await Network.resumeDownload(resumeData, {
      onProgress: (progress) => updates.push(progress),
    });

    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await partialsIn(folder)).toEqual([]);
    // Progress counts the bytes the partial file already had.
    expect(updates[0]?.bytesDone).toBeGreaterThanOrEqual(kept);
    expect(updates.at(-1)?.bytesDone).toBe(SIZE);

    for (const update of updates) {
      expect(update.totalBytes).toBe(SIZE);
    }

    const requests = await recorded(id);
    expect(requests.length).toBe(2);
    expect(requests[1]?.headers.range).toBe(`bytes=${kept}-`);
    expect(requests[1]?.headers["if-range"]).toBe(`"fixture-${SIZE}-v0"`);
    expect(requests[1]?.status).toBe(206);
  });

  it("gives resume data once, before the first progress, and it resumes the stopped download", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const id = recordId("given");
    const events: Array<string> = [];
    const given: Array<string> = [];

    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}?record=${id}`, destination, {
        resumable: true,
        signal,
        onResumeData: (data) => {
          events.push("resume data");
          given.push(data);
        },
        onProgress: () => events.push("progress"),
      }),
    );

    expect(error.code).toBe("cancelled");
    expect(given).toHaveLength(1);
    expect(events.slice(0, 2)).toEqual(["resume data", "progress"]);
    const kept = (await partialsIn(folder))[0]?.size ?? 0;
    expect(kept).toBeGreaterThan(0);

    await Network.resumeDownload(given[0] ?? "");
    await expectFixture(destination, SIZE);
    expect((await recorded(id))[1]?.headers.range).toBe(`bytes=${kept}-`);
  });

  it("gives resume data again when it continues and when it starts over, for the URL it used", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const { resumeData } = await stopResumable(`${BASE}/fixture/${SIZE}`, destination, folder);
    const id = recordId("given-again");
    const continuing: Array<string> = [];
    const startingOver: Array<string> = [];

    await stopTransfer((signal) =>
      Network.resumeDownload(resumeData, {
        url: `${BASE}/resigned/${SIZE}?record=${id}`,
        signal,
        onResumeData: (data) => continuing.push(data),
      }),
    );

    expect(continuing).toHaveLength(1);

    await stopTransfer((signal) =>
      Network.resumeDownload(continuing[0] ?? "", {
        url: `${BASE}/fixture/${SIZE}?version=1&record=${id}`,
        signal,
        onResumeData: (data) => startingOver.push(data),
      }),
    );

    expect(startingOver).toHaveLength(1);
    await Network.resumeDownload(startingOver[0] ?? "");
    await expectFixture(destination, SIZE, 1);

    const requests = await recorded(id);
    expect(requests.map((request) => request.status)).toEqual([206, 200, 206]);
    expect(requests[2]?.headers["if-range"]).toBe(`"fixture-${SIZE}-v1"`);
  });

  it("takes over a download that still runs, which rejects cancelled", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const id = recordId("take-over");
    let given = "";

    const first = rejection(
      Network.download(`${BASE}/fixture/${SIZE}?slow=50&record=${id}`, destination, {
        resumable: true,
        onResumeData: (data) => {
          given = data;
        },
      }),
    );

    await waitFor(() => expect(given).not.toBe(""));
    const file = await Network.resumeDownload(given);

    expect((await first).code).toBe("cancelled");
    expect(file.uri).toBe(destination.uri);
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
    expect(await recorded(id)).toHaveLength(2);
  });

  it("lets the last of several resumes finish the download", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    let given = "";

    const first = rejection(
      Network.download(`${BASE}/fixture/${SIZE}?slow=50`, destination, {
        resumable: true,
        onResumeData: (data) => {
          given = data;
        },
      }),
    );

    await waitFor(() => expect(given).not.toBe(""));
    const second = rejection(Network.resumeDownload(given));
    await Network.resumeDownload(given);

    expect((await first).code).toBe("cancelled");
    expect((await second).code).toBe("cancelled");
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  it("discards the partial file with the resume data a running download gave", async () => {
    const folder = nextDirectory();
    const given: Array<string> = [];

    await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, folder, {
        resumable: true,
        signal,
        onResumeData: (data) => given.push(data),
      }),
    );

    expect((await partialsIn(folder)).length).toBe(1);
    await Network.discardResumeData(given[0] ?? "");
    expect(await namesIn(folder)).toEqual([]);
  });

  it("gives no resume data without resumable, for a 4xx reply, or for a complete partial file", async () => {
    const folder = nextDirectory();
    const given: Array<string> = [];
    const onResumeData = (data: string) => given.push(data);

    await Network.download(`${BASE}/fixture/512`, folder, { onResumeData });
    await rejection(
      Network.download(`${BASE}/status/404`, folder, { resumable: true, onResumeData }),
    );

    // Last-Modified is the same for every size, so the shorter file is the partial file, complete.
    const destination = FileSystem.file(`${folder.uri}a.bin`);

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}?validator=last-modified`,
      destination,
      folder,
    );

    const kept = partial.size ?? 0;

    await Network.resumeDownload(resumeData, {
      url: `${BASE}/fixture/${kept}?validator=last-modified`,
      onResumeData,
    });

    await expectFixture(destination, kept);
    expect(given).toEqual([]);
  });

  it("asks the original URL again and resumes at the other origin it redirects to", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const first = recordId("resume-redirect-first");
    const second = recordId("resume-redirect-second");
    const url = redirectTo(`${OTHER_ORIGIN}/fixture/${SIZE}?record=${second}`, { record: first });

    const error = await stopTransfer((signal) =>
      Network.download(url, destination, { resumable: true, headers: CALLER_HEADERS, signal }),
    );

    expect(error.code).toBe("cancelled");
    const kept = (await partialsIn(folder))[0]?.size ?? 0;
    expect(kept).toBeGreaterThan(0);

    await Network.resumeDownload(error.resumeData ?? "");
    await expectFixture(destination, SIZE);

    const asked = await recorded(first);
    expect(asked).toHaveLength(2);
    expectCallerHeaders(asked[1]);
    const requests = await recorded(second);
    expect(requests).toHaveLength(2);
    expectNoCallerHeaders(requests[1]);
    expect(requests[1]?.headers.range).toBe(`bytes=${kept}-`);
    expect(requests[1]?.headers["if-range"]).toBe(`"fixture-${SIZE}-v0"`);
    expect(requests[1]?.status).toBe(206);
  });

  it("sends Last-Modified in If-Range when the reply had no ETag", async () => {
    const folder = nextDirectory();
    const id = recordId("last-modified");

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}?validator=last-modified&record=${id}`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    const kept = partial.size ?? 0;
    await Network.resumeDownload(resumeData);
    const requests = await recorded(id);
    expect(requests[1]?.headers.range).toBe(`bytes=${kept}-`);
    expect(requests[1]?.headers["if-range"]).toBe(new Date(Date.UTC(2026, 8, 1)).toUTCString());
    expect(requests[1]?.status).toBe(206);
    await expectFixture(FileSystem.file(`${folder.uri}a.bin`), SIZE);
  });

  it("starts over when the first reply had no validator", async () => {
    const folder = nextDirectory();
    const id = recordId("no-validator");

    const { resumeData } = await stopResumable(
      `${BASE}/fixture/${SIZE}?validator=none&record=${id}`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    await Network.resumeDownload(resumeData);
    const requests = await recorded(id);
    expect(requests[1]?.headers.range).toBeUndefined();
    await expectFixture(FileSystem.file(`${folder.uri}a.bin`), SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  it("starts over when the server ignores ranges", async () => {
    const folder = nextDirectory();

    const { resumeData } = await stopResumable(
      `${BASE}/fixture/${SIZE}?noRange=1`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    await Network.resumeDownload(resumeData);
    await expectFixture(FileSystem.file(`${folder.uri}a.bin`), SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  it("starts over when the partial file is gone", async () => {
    const folder = nextDirectory();

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    await partial.remove();
    await Network.resumeDownload(resumeData);
    await expectFixture(FileSystem.file(`${folder.uri}a.bin`), SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  it("gives networkError with resume data when the connection drops, and continues from a new URL", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);

    const error = await rejection(
      Network.download(`${BASE}/fixture/${SIZE}?dropAfter=${DROP_AFTER}`, destination, {
        resumable: true,
      }),
    );

    expect(error.code).toBe("networkError");
    expect(error.resumeData).toEqual(expect.any(String));
    const [partial] = await partialsIn(folder);
    // Read before resuming: once the resume installs the partial file, its size reads undefined.
    const kept = partial?.size ?? 0;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThanOrEqual(DROP_AFTER);
    const id = recordId("resigned");

    await Network.resumeDownload(error.resumeData ?? "", {
      url: `${BASE}/resigned/${SIZE}?record=${id}`,
    });

    const requests = await recorded(id);
    expect(requests[0]?.headers.range).toBe(`bytes=${kept}-`);
    expect(requests[0]?.status).toBe(206);
    await expectFixture(destination, SIZE);
  });

  it("starts over from a new URL whose validator changed and matches the new digest", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const { resumeData } = await stopResumable(`${BASE}/fixture/${SIZE}`, destination, folder);
    const id = recordId("changed");

    await Network.resumeDownload(resumeData, {
      url: `${BASE}/fixture/${SIZE}?version=1&record=${id}`,
    });

    const requests = await recorded(id);
    expect(requests[0]?.status).toBe(200);
    await expectFixture(destination, SIZE, 1);
    expect(await destination.hash("sha256")).toBe(await digestOf(SIZE, "version=1"));
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  for (const validator of ["etag", "last-modified"]) {
    it(`starts over when the file changed and the server ignores If-Range (${validator})`, async () => {
      const folder = nextDirectory();
      const destination = FileSystem.file(`${folder.uri}a.bin`);

      const { resumeData } = await stopResumable(
        `${BASE}/fixture/${SIZE}?validator=${validator}`,
        destination,
        folder,
      );

      const id = recordId("ignored-if-range");
      const given: Array<string> = [];

      await Network.resumeDownload(resumeData, {
        url: `${BASE}/fixture/${SIZE}?version=1&validator=${validator}&ignoreIfRange=1&record=${id}`,
        onResumeData: (data) => given.push(data),
      });

      expect(given).toHaveLength(1);

      expect((await recorded(id)).map((request) => request.status)).toEqual([206, 200]);
      await expectFixture(destination, SIZE, 1);
      expect(await namesIn(folder)).toEqual(["a.bin"]);
    });
  }

  it("starts over when a changed file is as long as the partial file and the server ignores If-Range", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      destination,
      folder,
    );

    const kept = partial.size ?? 0;
    const id = recordId("same-length");

    await Network.resumeDownload(resumeData, {
      url: `${BASE}/fixture/${kept}?version=1&ignoreIfRange=1&record=${id}`,
    });

    expect((await recorded(id)).map((request) => request.status)).toEqual([416, 200]);
    await expectFixture(destination, kept, 1);
  });

  it("keeps the partial file unchanged and gives resume data again after a 403", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      destination,
      folder,
    );

    const size = partial.size;
    const digest = await partial.hash("sha256");

    const error = await rejection(
      Network.resumeDownload(resumeData, { url: `${BASE}/status/403` }),
    );

    expect(error.code).toBe("httpError");
    expect(error.status).toBe(403);
    expect(error.resumeData).toEqual(expect.any(String));
    const [kept] = await partialsIn(folder);
    expect(kept?.uri).toBe(partial.uri);
    expect(kept?.size).toBe(size);
    expect(await kept?.hash("sha256")).toBe(digest);
    expect(destination.exists).toBe(false);
    await Network.resumeDownload(error.resumeData ?? "", { url: `${BASE}/fixture/${SIZE}` });
    await expectFixture(destination, SIZE);
  });

  it("can stop a resumed download and resume again", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const first = await stopResumable(`${BASE}/fixture/${SIZE}`, destination, folder);

    const second = await stopTransfer((signal) =>
      Network.resumeDownload(first.resumeData, { signal }),
    );

    expect(second.code).toBe("cancelled");
    expect(second.resumeData).toEqual(expect.any(String));
    expect((await partialsIn(folder)).length).toBe(1);
    await Network.resumeDownload(second.resumeData ?? "");
    await expectFixture(destination, SIZE);
    expect(await namesIn(folder)).toEqual(["a.bin"]);
  });

  it("resumes into a Directory destination under the name the first reply gave", async () => {
    const folder = nextDirectory();

    const { resumeData } = await stopResumable(
      `${BASE}/fixture/${SIZE}/report.bin`,
      folder,
      folder,
    );

    const file = await Network.resumeDownload(resumeData);
    expect(file.basename).toBe("report.bin");
    expect(file.parentUri).toBe(folder.uri);
    await expectFixture(file, SIZE);
    expect(await namesIn(folder)).toEqual(["report.bin"]);
  });

  it("keeps overwrite from the original download and the old file until the swap", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    await destination.writeText("old");

    const { resumeData } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      destination,
      folder,
      true,
    );

    expect(await destination.text()).toBe("old");
    await Network.resumeDownload(resumeData);
    await expectFixture(destination, SIZE);
  });

  it("discards the partial file, and a second discard does nothing", async () => {
    const folder = nextDirectory();

    const { resumeData } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    await Network.discardResumeData(resumeData);
    expect(await namesIn(folder)).toEqual([]);
    await Network.discardResumeData(resumeData);
    expect(await namesIn(folder)).toEqual([]);
  });

  it("leaves an unrelated partial file in place while other downloads in its folder finish or stop", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      destination,
      folder,
    );

    const kept = partial.size ?? 0;
    expect(kept).toBeGreaterThan(0);

    // A plain download, and a resumable one that completes, in the same folder.
    await Network.download(`${BASE}/fixture/${SIZE}`, FileSystem.file(`${folder.uri}b.bin`));
    await Network.download(`${BASE}/fixture/${SIZE}`, FileSystem.file(`${folder.uri}c.bin`), {
      resumable: true,
    });

    // A resumable download that stops leaves its own partial file beside the first.
    const other = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, FileSystem.file(`${folder.uri}d.bin`), {
        resumable: true,
        signal,
      }),
    );

    expect(other.code).toBe("cancelled");
    const partials = await partialsIn(folder);
    expect(partials.length).toBe(2);
    expect(partials.find((entry) => entry.uri === partial.uri)?.size).toBe(kept);
    await Network.resumeDownload(resumeData);
    await expectFixture(destination, SIZE);

    if (other.resumeData !== undefined) {
      await Network.discardResumeData(other.resumeData);
    }

    expect(await namesIn(folder)).toEqual(["a.bin", "b.bin", "c.bin"]);
  });

  it("does nothing when resume data is discarded after the download was resumed", async () => {
    const folder = nextDirectory();
    const destination = FileSystem.file(`${folder.uri}a.bin`);
    const { resumeData } = await stopResumable(`${BASE}/fixture/${SIZE}`, destination, folder);
    await Network.resumeDownload(resumeData);
    await Network.discardResumeData(resumeData);
    await expectFixture(destination, SIZE);
  });

  it("rejects invalidArgument for malformed resume data or resume data from the other platform", async () => {
    const other = Platform.OS === "ios" ? "android" : "ios";

    for (const data of [
      "",
      "not base64!",
      btoa("[]"),
      btoa(JSON.stringify({ v: 1, platform: other })),
    ]) {
      expect((await rejection(Network.resumeDownload(data))).code).toBe("invalidArgument");
      expect((await rejection(Network.discardResumeData(data))).code).toBe("invalidArgument");
    }
  });

  it("starts nothing for an aborted signal and keeps the partial file", async () => {
    const folder = nextDirectory();

    const { resumeData, partial } = await stopResumable(
      `${BASE}/fixture/${SIZE}`,
      FileSystem.file(`${folder.uri}a.bin`),
      folder,
    );

    const size = partial.size;

    const error = await rejection(Network.resumeDownload(resumeData, { signal: abortedSignal() }));

    expect(error.code).toBe("cancelled");
    expect((await partialsIn(folder))[0]?.size).toBe(size);
    await Network.discardResumeData(resumeData);
  });

  it("has no resume data and no partial file when a download without resumable is stopped", async () => {
    const folder = nextDirectory();

    const error = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${SIZE}`, FileSystem.file(`${folder.uri}a.bin`), {
        signal,
      }),
    );

    expect(error.code).toBe("cancelled");
    expect(error.resumeData).toBeUndefined();
    expect(await namesIn(folder)).toEqual([]);
  });
});
