import { describe, expect, it, waitFor } from "react-native-harness";
import { File, FileSystem, Network, Paths } from "react-native-nitro-file-manager";
import type { ByteProgress } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { RequestHeadersSchema } from "./fixtureServerSchemas";
import {
  abortAfterFinishing,
  abortedSignal,
  deadlineSignal,
  BASE,
  CALLER_HEADERS,
  CLOSED,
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

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

// Larger than one 64 KiB chunk.
const SMALL_SIZE = 70_000;

describe("Network downloads", () => {
  const root = setupCacheRoot("harness-network");
  let sequence = 0;

  function nextFile(extension = "bin"): File {
    sequence += 1;

    return FileSystem.file(`${root.uri}${sequence}.${extension}`);
  }

  function nextDirectory() {
    sequence += 1;
    const directory = root.createDirectory(`dir-${sequence}`);

    return directory;
  }

  // Destinations and naming

  it("downloads to a File and matches the fixture digest", async () => {
    const destination = nextFile();
    const result = await Network.download(`${BASE}/fixture/${1024 * 1024 + 17}`, destination);
    expect(result.uri).toBe(destination.uri);
    await expectFixture(destination, 1024 * 1024 + 17);
  });

  it("downloads an empty body", async () => {
    const destination = nextFile();
    await Network.download(`${BASE}/fixture/0`, destination);
    expect(destination.exists).toBe(true);
    expect(destination.size).toBe(0);
  });

  it("names a Directory download from Content-Disposition and keeps its Unicode form", async () => {
    const directory = nextDirectory();
    // A precomposed e-acute, a decomposed e plus combining acute, and a CJK character.
    const name = "report caf\u00e9 cafe\u0301 \u4e2d.bin";

    const result = await Network.download(
      `${BASE}/fixture/4096?name=${encodeURIComponent(name)}`,
      directory,
    );

    expect(result.basename).toBe(name);
    expect(result.uri).toBe(Paths.join(directory, name));
    await expectFixture(result, 4096);
    expect(await namesIn(directory)).toEqual([name]);
  });

  it("keeps a Content-Disposition name that tries to leave the folder inside it", async () => {
    const directory = nextDirectory();

    const parent = await Network.download(
      `${BASE}/fixture/512?rawName=${encodeURIComponent("../evil.bin")}`,
      directory,
    );

    expect(parent.basename).toBe(".._evil.bin");
    expect(parent.parentUri).toBe(directory.uri);

    const nested = await Network.download(
      `${BASE}/fixture/512?name=${encodeURIComponent("inner/name.bin")}`,
      directory,
    );

    expect(nested.basename).toBe("inner_name.bin");
    expect(nested.parentUri).toBe(directory.uri);
    const dots = await Network.download(`${BASE}/fixture/512?rawName=..`, directory);
    expect(dots.basename).toBe("download");
    expect(await namesIn(directory)).toEqual([".._evil.bin", "download", "inner_name.bin"]);
    expect(await namesIn(root)).not.toContain("evil.bin");
    await expectFixture(parent, 512);
  });

  it("names a Directory download from the last segment of the final URL", async () => {
    const directory = nextDirectory();
    const result = await Network.download(`${BASE}/fixture/2048/photo.jpg?x=1`, directory);
    expect(result.basename).toBe("photo.jpg");
    await expectFixture(result, 2048);
    const redirected = await Network.download(`${BASE}/redirect/2/512`, nextDirectory());
    expect(redirected.basename).toBe("512");
    await expectFixture(redirected, 512);
  });

  it("names a Directory download 'download' when the URL path has no last segment", async () => {
    const result = await Network.download(`${BASE}/`, nextDirectory());
    expect(result.basename).toBe("download");
    await expectFixture(result, 16);
  });

  it("sends custom headers", async () => {
    const destination = nextFile("json");
    await Network.download(`${BASE}/echo-headers`, destination, {
      headers: { Authorization: "Bearer token-123", "X-Test": "value" },
    });
    const headers = parse(RequestHeadersSchema, JSON.parse(await destination.text()));
    expect(headers.authorization).toBe("Bearer token-123");
    expect(headers["x-test"]).toBe("value");
  });

  it("follows redirects", async () => {
    const destination = nextFile();
    await Network.download(`${BASE}/redirect/3/512`, destination);
    await expectFixture(destination, 512);
  });

  it("follows a redirect to another origin with none of the caller's headers", async () => {
    const first = recordId("redirect-first");
    const second = recordId("redirect-second");
    const destination = nextFile();

    await Network.download(
      redirectTo(`${OTHER_ORIGIN}/fixture/512?record=${second}`, { record: first }),
      destination,
      { headers: CALLER_HEADERS },
    );

    await expectFixture(destination, 512);
    expectCallerHeaders((await recorded(first))[0]);
    const requests = await recorded(second);
    expect(requests).toHaveLength(1);
    expectNoCallerHeaders(requests[0]);
  });

  it("keeps the caller's headers off once a redirect left the origin, even when it returns", async () => {
    const record = recordId("redirect-returns");
    const destination = nextFile();
    const fixtureUrl = `${BASE}/fixture/512?record=${record}`;
    const returningUrl = redirectTo(fixtureUrl, { origin: OTHER_ORIGIN, record });
    const onwardUrl = redirectTo(returningUrl, { origin: OTHER_ORIGIN, record });

    await Network.download(redirectTo(onwardUrl, { record }), destination, {
      headers: CALLER_HEADERS,
    });

    await expectFixture(destination, 512);
    const [first, ...rest] = await recorded(record);
    expectCallerHeaders(first);
    expect(rest).toHaveLength(3);

    for (const request of rest) {
      expectNoCallerHeaders(request);
    }
  });

  it("carries the caller's headers through a redirect within the origin", async () => {
    const record = recordId("redirect-same-origin");

    await Network.download(redirectTo(`${BASE}/fixture/512?record=${record}`), nextFile(), {
      headers: CALLER_HEADERS,
    });

    const requests = await recorded(record);
    expect(requests).toHaveLength(1);
    expectCallerHeaders(requests[0]);
  });

  it("does not send on a cookie that a redirect's reply set", async () => {
    for (const origin of [BASE, OTHER_ORIGIN]) {
      const record = recordId("redirect-cookie");
      const target = `${origin}/fixture/512?record=${record}`;
      await Network.download(redirectTo(target, { cookie: true }), nextFile());
      const requests = await recorded(record);
      expect(requests).toHaveLength(1);
      expect(requests[0]?.headers.cookie).toBeUndefined();
    }
  });

  it("follows a redirect to another origin whose Location is not ASCII", async () => {
    const destination = nextFile();
    await Network.download(redirectTo(`${OTHER_ORIGIN}/fixture/512/caf\u00e9.bin`), destination);
    await expectFixture(destination, 512);
  });

  it("rejects networkError for redirects between two origins that never end", async () => {
    const directory = nextDirectory();
    const loop = `${BASE}/redirect-loop?between=${encodeURIComponent(`${BASE},${OTHER_ORIGIN}`)}`;
    const error = await rejection(Network.download(loop, directory));
    expect(error.code).toBe("networkError");
    expect(await namesIn(directory)).toEqual([]);
  });

  it("downloads several files in parallel", async () => {
    const sizes = [1, 1000, 65_536, 65_537, 300_000];
    const files = sizes.map(() => nextFile());
    await Promise.all(
      files.map((file, index) => Network.download(`${BASE}/fixture/${sizes[index]}`, file)),
    );

    for (const [index, file] of files.entries()) {
      await expectFixture(file, sizes[index] ?? 0);
    }
  });

  it("completes a download whose promise nothing holds", async () => {
    const destination = nextFile();
    const size = 512 * 1024;

    (() => {
      Network.download(`${BASE}/fixture/${size}?slow=5`, destination).catch(() => {});
    })();

    await waitFor(() => expect(destination.size).toBe(size), { timeout: 20_000 });
    await expectFixture(destination, size);
  });

  // Progress

  it("reports progress in order and a final update before it resolves", async () => {
    const size = 2 * 1024 * 1024;
    const updates: Array<ByteProgress> = [];
    let resolved = false;
    let finalBeforeResolve = false;

    await Network.download(`${BASE}/fixture/${size}?slow=10`, nextFile(), {
      onProgress: (progress) => {
        updates.push(progress);
        finalBeforeResolve = progress.bytesDone === size && !resolved;
      },
    });

    resolved = true;
    expect(finalBeforeResolve).toBe(true);
    expect(updates.length).toBeGreaterThanOrEqual(2);

    for (let index = 1; index < updates.length; index++) {
      expect(updates[index]?.bytesDone).toBeGreaterThanOrEqual(updates[index - 1]?.bytesDone ?? 0);
    }

    for (const update of updates) {
      expect(update.totalBytes).toBe(size);
    }

    const count = updates.length;
    await sleep(300);
    expect(updates.length).toBe(count);
  });

  it("reports undefined totalBytes for a chunked reply", async () => {
    const size = 200 * 1024;
    const updates: Array<ByteProgress> = [];
    const destination = nextFile();

    await Network.download(`${BASE}/fixture/${size}?chunked=1&slow=5`, destination, {
      onProgress: (progress) => updates.push(progress),
    });

    expect(updates.length).toBeGreaterThanOrEqual(1);

    for (const update of updates) {
      expect(update.totalBytes).toBeUndefined();
    }

    expect(updates.at(-1)?.bytesDone).toBe(size);
    await expectFixture(destination, size);
  });

  // Cancellation

  it("rejects cancelled after an abort, with no partial file left when it rejects", async () => {
    const directory = nextDirectory();
    let updates = 0;

    const error = await stopTransfer((signal) =>
      Network.download(
        `${BASE}/fixture/${4 * 1024 * 1024}`,
        FileSystem.file(`${directory.uri}a.bin`),
        {
          signal,
          onProgress: () => {
            updates += 1;
          },
        },
      ),
    );

    expect(error.code).toBe("cancelled");
    expect(error.resumeData).toBeUndefined();
    expect(await namesIn(directory)).toEqual([]);
    expect(updates).toBeGreaterThan(0);
    const count = updates;
    await sleep(300);
    expect(updates).toBe(count);
  });

  it("starts nothing for an aborted signal", async () => {
    const destination = nextFile();
    const id = recordId("pre-aborted");

    const error = await rejection(
      Network.download(`${BASE}/fixture/1024?record=${id}`, destination, {
        signal: abortedSignal(),
      }),
    );

    expect(error.code).toBe("cancelled");
    await sleep(200);
    expect(await recorded(id)).toEqual([]);
    expect(destination.exists).toBe(false);
  });

  it("resolves with the file when the abort arrives after the download finished", async () => {
    const destination = nextFile();

    const result = await abortAfterFinishing((signal) =>
      Network.download(`${BASE}/fixture/${SMALL_SIZE}`, destination, { signal }),
    );

    expect(result.uri).toBe(destination.uri);
    await expectFixture(destination, SMALL_SIZE);
  });

  it("stops at a deadline", async () => {
    const directory = nextDirectory();

    const error = await rejection(
      Network.download(
        `${BASE}/fixture/${8 * 1024 * 1024}?slow=50`,
        FileSystem.file(`${directory.uri}late.bin`),
        { signal: deadlineSignal(300) },
      ),
    );

    expect(error.code).toBe("cancelled");
    expect(await namesIn(directory)).toEqual([]);
  });

  // Failures

  for (const status of [404, 500]) {
    it(`rejects httpError with status ${status} and writes nothing`, async () => {
      const directory = nextDirectory();
      const error = await rejection(Network.download(`${BASE}/status/${status}`, directory));
      expect(error.code).toBe("httpError");
      expect(error.status).toBe(status);
      expect(error.resumeData).toBeUndefined();
      expect(await namesIn(directory)).toEqual([]);
    });
  }

  it("rejects httpError without touching an existing file, even with overwrite", async () => {
    const destination = nextFile();
    await destination.writeText("keep me");

    const error = await rejection(
      Network.download(`${BASE}/status/500`, destination, { overwrite: true }),
    );

    expect(error.code).toBe("httpError");
    expect(await destination.text()).toBe("keep me");
  });

  it("rejects networkError when nothing listens", async () => {
    const destination = nextFile();
    const error = await rejection(Network.download(`${CLOSED}/fixture/1`, destination));
    expect(error.code).toBe("networkError");
    expect(error.status).toBeUndefined();
    expect(destination.exists).toBe(false);
  });

  it("rejects networkError and removes the partial file when the connection drops", async () => {
    const directory = nextDirectory();

    const error = await rejection(
      Network.download(
        `${BASE}/fixture/${1024 * 1024}?dropAfter=200000`,
        FileSystem.file(`${directory.uri}a.bin`),
      ),
    );

    expect(error.code).toBe("networkError");
    expect(error.resumeData).toBeUndefined();
    expect(await partialsIn(directory)).toEqual([]);
    expect(await namesIn(directory)).toEqual([]);
  });

  it("rejects networkError when the connection closes before a small body reaches its Content-Length, and leaves no file", async () => {
    const directory = nextDirectory();
    const destination = FileSystem.file(`${directory.uri}a.bin`);

    // One write of half the announced body, then the server closes: as a cut upload reply arrives.
    const pending = Network.download(`${BASE}/fixture/2000?dropAfter=1000`, destination);

    pending.then(
      (file) => {
        console.log(`download whose body was cut resolved with ${file.size ?? "no"} bytes of 2000`);
      },
      () => {},
    );

    const error = await rejection(pending);
    expect(error.code).toBe("networkError");
    expect(await partialsIn(directory)).toEqual([]);
    expect(await namesIn(directory)).toEqual([]);
  });

  it("rejects alreadyExists without overwrite, and an aborted overwrite keeps the old file", async () => {
    const destination = nextFile();
    await destination.writeText("old");
    const error = await rejection(Network.download(`${BASE}/fixture/100`, destination));
    expect(error.code).toBe("alreadyExists");
    expect(await destination.text()).toBe("old");

    const stopped = await stopTransfer((signal) =>
      Network.download(`${BASE}/fixture/${2 * 1024 * 1024}`, destination, {
        overwrite: true,
        signal,
      }),
    );

    expect(stopped.code).toBe("cancelled");
    expect(await destination.text()).toBe("old");
    await Network.download(`${BASE}/fixture/100`, destination, { overwrite: true });
    await expectFixture(destination, 100);
  });

  it("rejects an existing name inside a Directory unless overwrite is set", async () => {
    const directory = nextDirectory();
    await directory.createFile("photo.jpg").writeText("old");
    const error = await rejection(Network.download(`${BASE}/fixture/100/photo.jpg`, directory));
    expect(error.code).toBe("alreadyExists");
    expect(await namesIn(directory)).toEqual(["photo.jpg"]);

    const result = await Network.download(`${BASE}/fixture/100/photo.jpg`, directory, {
      overwrite: true,
    });

    await expectFixture(result, 100);
    expect(await namesIn(directory)).toEqual(["photo.jpg"]);
  });

  it("rejects notFound for a missing destination directory or parent", async () => {
    sequence += 1;
    const missing = FileSystem.directory(`${root.uri}missing-${sequence}/`);
    expect((await rejection(Network.download(`${BASE}/fixture/100`, missing))).code).toBe(
      "notFound",
    );
    expect(missing.exists).toBe(false);
    const orphan = FileSystem.file(`${missing.uri}child.bin`);
    expect((await rejection(Network.download(`${BASE}/fixture/100`, orphan))).code).toBe(
      "notFound",
    );
  });

  it("rejects isADirectory when a folder is in the way", async () => {
    const destination = nextFile();
    FileSystem.directory(`${destination.uri}/`).create();

    const error = await rejection(
      Network.download(`${BASE}/fixture/100`, destination, { overwrite: true }),
    );

    expect(error.code).toBe("isADirectory");
    expect(FileSystem.directory(`${destination.uri}/`).exists).toBe(true);
  });

  it("rejects invalidArgument for a malformed or non-HTTP URL", async () => {
    for (const url of ["", "not a url", "ftp://example.com/file", "file:///etc/hosts"]) {
      expect((await rejection(Network.download(url, nextFile()))).code).toBe("invalidArgument");
    }
  });

  it("rejects invalidArgument for a destination this library did not create", async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no native file, so the download must reject it
    const foreign = Object.create(File.prototype) as File;
    expect((await rejection(Network.download(`${BASE}/fixture/1`, foreign))).code).toBe(
      "invalidArgument",
    );
  });
});
