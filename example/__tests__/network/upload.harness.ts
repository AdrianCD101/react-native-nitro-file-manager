import { Platform } from "react-native";
import { describe, expect, it, waitFor } from "react-native-harness";
import { File, FileSystem, Network } from "react-native-nitro-file-manager";
import type { ByteProgress, FileSystemEntry, UploadResult } from "react-native-nitro-file-manager";
import { parse } from "valibot";

import { rejection, setupCacheRoot } from "../harnessSupport";
import { uploadRequests, uploadSummary } from "./backgroundUploadSupport";
import { UploadSummarySchema } from "./fixtureServerSchemas";
import type { UploadSummary } from "./fixtureServerSchemas";
import {
  abortAfterFinishing,
  abortedSignal,
  BASE,
  CLOSED,
  OTHER_ORIGIN,
  recordId,
  stopTransfer,
} from "./networkHarnessSupport";

// The largest reply body `upload` keeps.
const REPLY_LIMIT = 16 * 1024 * 1024;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function summaryOf(result: UploadResult): UploadSummary {
  return parse(UploadSummarySchema, JSON.parse(result.body));
}

function pattern(length: number, seed: number): Uint8Array {
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff;
  }

  return bytes;
}

describe("Network uploads", () => {
  const root = setupCacheRoot("harness-upload");
  let sequence = 0;

  async function source(length: number, extension = "bin"): Promise<File> {
    sequence += 1;
    const file = FileSystem.file(`${root.uri}${sequence}.${extension}`);
    await file.writeBytes(pattern(length, sequence));

    return file;
  }

  // Binary bodies

  it("sends the file as the raw body with POST", async () => {
    const file = await source(1024 * 1024 + 17);

    const result = await Network.upload(file, `${BASE}/upload`, {
      mimeType: "application/octet-stream",
    });

    expect(result.status).toBe(200);
    const summary = summaryOf(result);
    expect(summary.method).toBe("POST");
    expect(summary.size).toBe(1024 * 1024 + 17);
    expect(summary.sha256).toBe(await file.hash("sha256"));
    expect(summary.contentType).toBe("application/octet-stream");
    expect(summary.parts).toBeNull();
  });

  it("resolves with a redirect's reply when it points at another origin, and sends that origin nothing", async () => {
    const record = recordId("upload-cross-origin");
    const target = `${OTHER_ORIGIN}/upload?record=${record}`;
    const file = await source(4096);
    // The other origin records what reaches it: one request for a direct upload.
    await Network.upload(file, target);
    expect(await uploadRequests(record)).toHaveLength(1);

    const result = await Network.upload(
      file,
      `${BASE}/upload?status=307&location=${encodeURIComponent(target)}`,
      { headers: { "X-Api-Key": "secret" } },
    );

    expect(result.status).toBe(307);
    expect(result.headers.location).toBe(target);
    expect(await uploadRequests(record)).toHaveLength(1);
  });

  it("resolves with a redirect's reply when its Location at another origin is not ASCII", async () => {
    const target = `${OTHER_ORIGIN}/caf\u00e9`;

    const result = await Network.upload(
      await source(16),
      `${BASE}/upload?status=307&location=${encodeURIComponent(target)}`,
    );

    expect(result.status).toBe(307);

    // URLSession decodes a header value as Latin-1, so iOS gives other characters.
    if (Platform.OS === "android") {
      expect(result.headers.location).toBe(target);
    }
  });

  it("resolves with a reply body of 16 MiB and rejects networkError for a larger one", async () => {
    const file = await source(16);
    const kept = await Network.upload(file, `${BASE}/upload?replySize=${REPLY_LIMIT}`);
    expect(kept.body.length).toBe(REPLY_LIMIT);

    const error = await rejection(
      Network.upload(file, `${BASE}/upload?replySize=${REPLY_LIMIT + 1}`),
    );

    expect(error.code).toBe("networkError");
  });

  it("sends an empty file", async () => {
    const summary = summaryOf(await Network.upload(await source(0), `${BASE}/upload`));
    expect(summary.size).toBe(0);
  });

  for (const method of ["PUT", "PATCH"] as const) {
    it(`sends with ${method}`, async () => {
      const file = await source(4096);
      const summary = summaryOf(await Network.upload(file, `${BASE}/upload`, { method }));
      expect(summary.method).toBe(method);
      expect(summary.sha256).toBe(await file.hash("sha256"));
    });
  }

  it("defaults the content type to the file's type, then octet-stream", async () => {
    const text = await source(16, "txt");
    expect(summaryOf(await Network.upload(text, `${BASE}/upload`)).contentType).toBe(
      text.type ?? "application/octet-stream",
    );
    const unknown = await source(16, "zzunknownext");
    expect(summaryOf(await Network.upload(unknown, `${BASE}/upload`)).contentType).toBe(
      "application/octet-stream",
    );
  });

  it("sends custom headers and the file's length", async () => {
    const summary = summaryOf(
      await Network.upload(await source(64), `${BASE}/upload`, {
        headers: { Authorization: "Bearer token-123", "X-Test": "value" },
      }),
    );

    expect(summary.headers.authorization).toBe("Bearer token-123");
    expect(summary.headers["x-test"]).toBe("value");
    expect(Number(summary.headers["content-length"])).toBe(64);
  });

  // Multipart bodies

  it("sends a multipart body with fields first and a named file part", async () => {
    const file = await source(200 * 1024 + 3);

    const summary = summaryOf(
      await Network.upload(file, `${BASE}/upload`, {
        mimeType: "image/png",
        body: {
          type: "multipart",
          fieldName: "upload",
          fields: { caption: "caf\u00e9 \u4e2d", album: "holiday" },
        },
      }),
    );

    expect(summary.contentType).toMatch(/^multipart\/form-data; boundary=/);
    const parts = summary.parts ?? [];
    expect(parts.map((part) => [part.name, part.value])).toEqual([
      ["album", "holiday"],
      ["caption", "caf\u00e9 \u4e2d"],
      ["upload", null],
    ]);
    const filePart = parts.at(-1);
    expect(filePart?.filename).toBe(file.basename);
    expect(filePart?.contentType).toBe("image/png");
    expect(filePart?.size).toBe(200 * 1024 + 3);
    expect(filePart?.sha256).toBe(await file.hash("sha256"));
  });

  it("encodes CR, LF and quotes in multipart names so they cannot add header lines", async () => {
    const summary = summaryOf(
      await Network.upload(await source(8), `${BASE}/upload`, {
        body: {
          type: "multipart",
          fieldName: 'up"load',
          fields: { "a\r\nX-Injected: 1": "v" },
        },
      }),
    );

    expect(summary.parts?.map((part) => part.name)).toEqual(["a%0D%0AX-Injected: 1", "up%22load"]);
  });

  it("names the multipart file part 'file' by default", async () => {
    const file = await source(10);

    const summary = summaryOf(
      await Network.upload(file, `${BASE}/upload`, { body: { type: "multipart" } }),
    );

    expect(summary.parts?.length).toBe(1);
    expect(summary.parts?.[0]?.name).toBe("file");
    expect(summary.parts?.[0]?.filename).toBe(file.basename);
  });

  // Replies

  it("resolves a reply outside 2xx with its status, headers and body", async () => {
    const result = await Network.upload(await source(32), `${BASE}/upload?status=422`);
    expect(result.status).toBe(422);
    expect(result.headers["content-type"]).toBe("application/json");
    expect(summaryOf(result).size).toBe(32);
  });

  it("lowercases response header names", async () => {
    const result = await Network.upload(await source(8), `${BASE}/upload`);

    for (const name of Object.keys(result.headers)) {
      expect(name).toBe(name.toLowerCase());
    }

    expect(result.headers["content-length"]).toBe(String(result.body.length));
  });

  // Progress

  it("reports progress in order and a final update before it resolves", async () => {
    const size = 3 * 1024 * 1024;
    const file = await source(size);
    const updates: Array<ByteProgress> = [];
    let resolved = false;
    let finalBeforeResolve = false;

    await Network.upload(file, `${BASE}/upload?slow=5`, {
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

  it("counts multipart framing in totalBytes", async () => {
    const size = 100 * 1024;
    let last: ByteProgress | undefined;

    const summary = summaryOf(
      await Network.upload(await source(size), `${BASE}/upload`, {
        body: { type: "multipart", fields: { a: "1" } },
        onProgress: (progress) => {
          last = progress;
        },
      }),
    );

    expect(summary.size).toBeGreaterThan(size);
    expect(last?.totalBytes).toBe(summary.size);
    expect(last?.bytesDone).toBe(summary.size);
  });

  it("completes an upload whose promise nothing holds", async () => {
    const size = 512 * 1024;
    const file = await source(size);
    const record = recordId("dropped-upload");

    (() => {
      Network.upload(file, `${BASE}/upload?slow=5&record=${record}`).catch(() => {});
    })();

    await waitFor(
      async () => {
        const response = await fetch(`${BASE}/uploads/${record}`);
        expect(response.status).toBe(200);
        expect(parse(UploadSummarySchema, await response.json()).size).toBe(size);
      },
      { timeout: 20_000 },
    );
  });

  // Cancellation

  it("rejects cancelled after an abort mid-upload, with no progress after it", async () => {
    const file = await source(8 * 1024 * 1024);
    let updates = 0;

    const error = await stopTransfer((signal) =>
      Network.upload(file, `${BASE}/upload`, {
        signal,
        onProgress: () => {
          updates += 1;
        },
      }),
    );

    expect(error.code).toBe("cancelled");
    const count = updates;
    await sleep(300);
    expect(updates).toBe(count);
  });

  it("resolves with the reply when the abort arrives after it", async () => {
    const file = await source(4096);

    const result = await abortAfterFinishing((signal) =>
      Network.upload(file, `${BASE}/upload`, { signal }),
    );

    expect(summaryOf(result).sha256).toBe(await file.hash("sha256"));
  });

  it("starts nothing for an aborted signal", async () => {
    const record = recordId("pre-aborted-upload");

    const error = await rejection(
      Network.upload(await source(16), `${BASE}/upload?record=${record}`, {
        signal: abortedSignal(),
      }),
    );

    expect(error.code).toBe("cancelled");
    await sleep(200);
    expect((await fetch(`${BASE}/uploads/${record}`)).status).toBe(404);
  });

  // Failures

  it("rejects notFound for a missing file", async () => {
    sequence += 1;
    const missing = FileSystem.file(`${root.uri}missing-${sequence}.bin`);
    expect((await rejection(Network.upload(missing, `${BASE}/upload`))).code).toBe("notFound");
  });

  it("rejects networkError when nothing listens", async () => {
    const error = await rejection(Network.upload(await source(16), `${CLOSED}/upload`));
    expect(error.code).toBe("networkError");
  });

  it("rejects networkError when the reply is cut inside its body, though the server received the whole request", async () => {
    const file = await source(4096);
    const record = recordId("cut-reply");

    const pending = Network.upload(file, `${BASE}/upload?record=${record}&status=201&cutReply=1`);

    // Evidence for a run where the platform hands the cut reply over as if it were whole.
    pending.then(
      (result) => {
        console.log(
          `upload whose reply was cut resolved: status ${result.status}, ${result.body.length} body characters, content-length ${result.headers["content-length"] ?? "none"}`,
        );
      },
      () => {},
    );

    const error = await rejection(pending);

    // The result carries the reply's body, so a cut body is no result. A background upload, whose
    // result has no body, resolves here instead (ADR-0036).
    expect(error.code).toBe("networkError");
    // A networkError does not prove the server got nothing: it had the request whole.
    const requests = await uploadRequests(record);
    console.log(`upload whose reply was cut: ${requests.length} request(s)`);
    expect(requests[0]?.finished).toBe(true);
    expect(requests[0]?.bytes).toBe(4096);
    expect((await uploadSummary(record)).sha256).toBe(await file.hash("sha256"));
  });

  it("rejects invalidArgument for a bad URL, a Directory or a foreign object", async () => {
    const file = await source(16);

    for (const url of ["", "not a url", "ftp://example.com/x"]) {
      expect((await rejection(Network.upload(file, url))).code).toBe("invalidArgument");
    }

    const entry: FileSystemEntry = root;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Directory as a File, to test runtime rejection
    const directory = entry as File;
    expect((await rejection(Network.upload(directory, `${BASE}/upload`))).code).toBe(
      "invalidArgument",
    );
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- no native file, so the upload must reject it
    const foreign = Object.create(File.prototype) as File;
    expect((await rejection(Network.upload(foreign, `${BASE}/upload`))).code).toBe(
      "invalidArgument",
    );
  });
});
