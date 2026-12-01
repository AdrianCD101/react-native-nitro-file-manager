import { describe, it, expect, beforeAll } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";

/**
 * Shared concurrency suite for both runners (Phase 4 hardening).
 *
 * ADR-0027 requires callers to await mutations of one file before touching
 * it again; everything else may overlap. These tests start many operations at
 * once and check that distinct files never bleed into each other, that
 * concurrent readers of one file all see the same bytes, and that one failure
 * never disturbs its siblings (Android runs them under a supervisor scope with
 * bounded parallelism; iOS runs them on a bounded concurrent operation queue).
 */

const PARALLEL = 32;

const SHARED_SIZE = 2 * 1024 * 1024;

function pattern(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff;
  }

  return bytes;
}

function toArray(buffer: ArrayBuffer): Array<number> {
  return Array.from(new Uint8Array(buffer));
}

describe("concurrency", () => {
  const root = setupCacheRoot("harness-concurrency");
  let shared: File;
  let sharedSha256: string;
  let sequence = 0;

  beforeAll(async () => {
    shared = root.createFile("shared.bin");
    await shared.writeBytes(pattern(SHARED_SIZE, 3).buffer);
    sharedSha256 = await shared.hash("sha256");
  });

  /** A location under the root that does not exist yet. */
  function nextFile(): File {
    return FileSystem.createFile(`${root.uri}${++sequence}.bin`);
  }

  // Parallel writes to distinct files

  it("writes text to many distinct files at once without mixing contents", async () => {
    const files = Array.from({ length: PARALLEL }, () => nextFile());
    await Promise.all(files.map((file, index) => file.writeText(`payload-${index}`)));
    const texts = await Promise.all(files.map((file) => file.text()));

    for (const [index, text] of texts.entries()) {
      expect(text).toBe(`payload-${index}`);
    }

    for (const [index, file] of files.entries()) {
      expect(file.size).toBe(`payload-${index}`.length);
    }
  });

  it("writes distinct binary patterns in parallel and reads each back intact", async () => {
    const files = Array.from({ length: PARALLEL }, () => nextFile());
    const length = 256 * 1024 + 13;
    await Promise.all(files.map((file, index) => file.writeBytes(pattern(length, index).buffer)));
    const buffers = await Promise.all(files.map((file) => file.bytes()));

    for (const [index, buffer] of buffers.entries()) {
      expect(buffer.byteLength).toBe(length);
      const view = new Uint8Array(buffer);
      const expected = pattern(length, index);

      for (const offset of [0, 1, 4093, length >> 1, length - 1]) {
        expect(view[offset]).toBe(expected[offset]);
      }
    }
  });

  it("appends to many distinct files in parallel without losing a write", async () => {
    const files = Array.from({ length: PARALLEL }, () => nextFile());
    await Promise.all(files.map((file) => file.writeText("start;")));
    await Promise.all(
      files.map((file, index) => file.writeText(`tail-${index}`, { append: true })),
    );
    const texts = await Promise.all(files.map((file) => file.text()));

    for (const [index, text] of texts.entries()) {
      expect(text).toBe(`start;tail-${index}`);
    }
  });

  it("creates, writes, and removes distinct files in overlapping waves", async () => {
    const first = Array.from({ length: PARALLEL }, () => nextFile());
    const second = Array.from({ length: PARALLEL }, () => nextFile());
    await Promise.all([
      ...first.map((file) => file.writeText("first")),
      ...second.map((file) => file.writeText("second")),
    ]);
    await Promise.all([
      ...first.map((file) => file.remove()),
      ...second.map((file) => file.writeText("second-again")),
    ]);

    for (const file of first) {
      expect(file.exists).toBe(false);
    }

    const texts = await Promise.all(second.map((file) => file.text()));

    for (const text of texts) {
      expect(text).toBe("second-again");
    }

    await Promise.all(second.map((file) => file.remove()));
  });

  it("copies one source to many destinations at once", async () => {
    const destinations = Array.from({ length: 8 }, () => nextFile());
    await Promise.all(destinations.map((destination) => shared.copy(destination)));

    const digests = await Promise.all(
      destinations.map((destination) => destination.hash("sha256")),
    );

    for (const digest of digests) {
      expect(digest).toBe(sharedSha256);
    }

    expect(shared.size).toBe(SHARED_SIZE);
    await Promise.all(destinations.map((destination) => destination.remove()));
  });

  // Parallel reads of the same file

  it("serves parallel bytes() reads of one file identically", async () => {
    const buffers = await Promise.all(Array.from({ length: PARALLEL }, () => shared.bytes()));
    const expected = pattern(SHARED_SIZE, 3);

    for (const buffer of buffers) {
      expect(buffer.byteLength).toBe(SHARED_SIZE);
      const view = new Uint8Array(buffer);

      for (const offset of [0, 1, 65_537, SHARED_SIZE >> 1, SHARED_SIZE - 1]) {
        expect(view[offset]).toBe(expected[offset]);
      }
    }
  });

  it("returns independent buffers to parallel readers", async () => {
    const small = nextFile();
    await small.writeBytes(new Uint8Array([1, 2, 3, 4]).buffer);
    const [first, second] = await Promise.all([small.bytes(), small.bytes()]);
    new Uint8Array(first)[0] = 99;
    expect(toArray(second)).toEqual([1, 2, 3, 4]);
  });

  it("mixes parallel base64, bytes, and hash reads of one file", async () => {
    const [base64, bytes, sha256, md5, secondSha256] = await Promise.all([
      shared.base64(),
      shared.bytes(),
      shared.hash("sha256"),
      shared.hash("md5"),
      shared.hash("sha256"),
    ]);

    expect(base64.length).toBe(Math.ceil(SHARED_SIZE / 3) * 4);
    expect(bytes.byteLength).toBe(SHARED_SIZE);
    expect(sha256).toBe(sharedSha256);
    expect(secondSha256).toBe(sharedSha256);
    expect(md5).toMatch(/^[0-9a-f]{32}$/);
  });

  it("serves parallel readable streams of one file to completion", async () => {
    const totals = await Promise.all(
      Array.from({ length: 8 }, async () => {
        let total = 0;
        await shared.readableStream().pipeTo(
          new WritableStream<Uint8Array>({
            write(chunk) {
              total += chunk.byteLength;
            },
          }),
        );

        return total;
      }),
    );

    for (const total of totals) {
      expect(total).toBe(SHARED_SIZE);
    }
  });

  it("lets independent handles read the same file while an async read is pending", async () => {
    const handles = Array.from({ length: 16 }, () => shared.open());

    try {
      const pending = shared.hash("sha256");

      for (const [index, handle] of handles.entries()) {
        handle.seek(index * 1024);
      }

      const heads = handles.map((handle) => new Uint8Array(handle.readBytes(4)));
      const expected = pattern(SHARED_SIZE, 3);

      for (const [index, head] of heads.entries()) {
        expect(head[0]).toBe(expected[index * 1024]);
        expect(head[3]).toBe(expected[index * 1024 + 3]);
      }

      expect(await pending).toBe(sharedSha256);
    } finally {
      for (const handle of handles) {
        handle.close();
      }
    }
  });

  // Failure isolation

  it("isolates a failing operation from its concurrent siblings", async () => {
    const missing = FileSystem.createFile(`${root.uri}missing-${++sequence}.bin`);
    const orphan = FileSystem.createFile(`${root.uri}missing-dir-${++sequence}/child.bin`);
    const good = Array.from({ length: 8 }, () => nextFile());

    const results = await Promise.allSettled([
      missing.text(),
      orphan.writeText("never"),
      shared.hash("sha256"),
      ...good.map((file, index) => file.writeText(`ok-${index}`)),
    ]);

    expect(results[0].status).toBe("rejected");
    expect(results[1].status).toBe("rejected");
    expect((await rejection(missing.text())).code).toBe("notFound");
    expect((await rejection(orphan.writeText("never"))).code).toBe("notFound");

    for (const result of results.slice(2)) {
      expect(result.status).toBe("fulfilled");
    }

    const texts = await Promise.all(good.map((file) => file.text()));

    for (const [index, text] of texts.entries()) {
      expect(text).toBe(`ok-${index}`);
    }
  });

  it("completes a burst larger than the native parallelism limit", async () => {
    const files = Array.from({ length: 64 }, () => nextFile());
    await Promise.all(files.map((file, index) => file.writeText(String(index))));
    const digests = await Promise.all(files.map((file) => file.hash("md5")));
    const texts = await Promise.all(files.map((file) => file.text()));

    for (const [index, text] of texts.entries()) {
      expect(text).toBe(String(index));
    }

    expect(new Set(digests).size).toBe(64);
  });
});
