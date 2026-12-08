import { describe, it, expect } from "react-native-harness";
import { FileSystem, FileSystemError } from "react-native-nitro-file-manager";
import type { File } from "react-native-nitro-file-manager";

import { rejection, setupCacheRoot } from "../harnessSupport";

/**
 * Shared stream suite for both runners. `harness.setup.js` installs
 * `web-streams-polyfill` before any suite runs, as an app would.
 */

const CHUNK = 64 * 1024;

const FIVE_MB = 5 * 1024 * 1024;

/** Deliberately not a multiple of the read chunk so writes straddle read boundaries. */
const WRITE_CHUNK = 100 * 1024 + 1;

function pattern(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index++) {
    bytes[index] = (index * 31 + seed) & 0xff;
  }

  return bytes;
}

function sameBytes(actual: Uint8Array, expected: Uint8Array, expectedOffset: number): boolean {
  for (let index = 0; index < actual.length; index++) {
    if (actual[index] !== expected[expectedOffset + index]) {
      return false;
    }
  }

  return true;
}

async function writeAll(file: File, bytes: Uint8Array, chunkLength: number): Promise<void> {
  const writer = file.writableStream().getWriter();

  for (let offset = 0; offset < bytes.length; offset += chunkLength) {
    await writer.write(bytes.subarray(offset, Math.min(offset + chunkLength, bytes.length)));
  }

  await writer.close();
}

describe("streams", () => {
  const root = setupCacheRoot("harness-streams");
  let sequence = 0;

  /** An existing empty child; `Directory.createFile` creates it on disk. */
  function nextFile(): File {
    return root.createFile(`${++sequence}.bin`);
  }

  /** A location under the root that does not exist yet. */
  function nextMissingFile(): File {
    return FileSystem.file(`${root.uri}${++sequence}-missing.bin`);
  }

  it("round-trips 5 MB through writableStream and readableStream in 64 KiB chunks", async () => {
    const file = nextFile();
    const source = pattern(FIVE_MB, 7);
    await writeAll(file, source, WRITE_CHUNK);
    expect(file.size).toBe(FIVE_MB);

    const reader = file.readableStream().getReader();
    let offset = 0;
    let chunks = 0;
    let mismatches = 0;

    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      if (value.byteLength !== CHUNK) {
        mismatches++;
      }

      if (!sameBytes(value, source, offset)) {
        mismatches++;
      }

      offset += value.byteLength;
      chunks++;
    }

    expect(offset).toBe(FIVE_MB);
    expect(chunks).toBe(FIVE_MB / CHUNK);
    expect(mismatches).toBe(0);
  });

  it("ends with a short chunk when the size is not a chunk multiple", async () => {
    const file = nextFile();
    const length = CHUNK + 3;
    await file.writeBytes(pattern(length, 1).buffer);
    const reader = file.readableStream().getReader();
    const sizes: Array<number> = [];

    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      sizes.push(value.byteLength);
    }

    expect(sizes).toEqual([CHUNK, 3]);
  });

  it("fills the buffers of a BYOB reader", async () => {
    const file = nextFile();
    const source = pattern(2500, 3);
    await file.writeBytes(source.buffer);
    const reader = file.readableStream().getReader({ mode: "byob" });
    const sizes: Array<number> = [];
    let offset = 0;
    let mismatches = 0;

    while (true) {
      const { done, value } = await reader.read(new Uint8Array(1000));

      if (done) {
        break;
      }

      sizes.push(value.byteLength);

      if (!sameBytes(value, source, offset)) {
        mismatches++;
      }

      offset += value.byteLength;
    }

    expect(sizes).toEqual([1000, 1000, 500]);
    expect(mismatches).toBe(0);
  });

  it("fills a BYOB view at its byte offset and leaves the rest of its buffer untouched", async () => {
    const file = nextFile();
    const source = pattern(2500, 3);
    await file.writeBytes(source.buffer);
    const reader = file.readableStream().getReader({ mode: "byob" });
    const buffer = new Uint8Array(1024).fill(0xee).buffer;
    const result = await reader.read(new Uint8Array(buffer, 7, 1000));
    await reader.cancel();

    if (result.done) {
      throw new Error("expected bytes before the end of the file");
    }

    const expected = new Uint8Array(1024).fill(0xee);
    expected.set(source.subarray(0, 1000), 7);
    // A BYOB read may transfer the buffer, so the bytes are checked through the returned view.
    expect(result.value.byteOffset).toBe(7);
    expect(result.value.byteLength).toBe(1000);
    expect(Array.from(new Uint8Array(result.value.buffer))).toEqual(Array.from(expected));
  });

  it("streams an empty file as an immediately done stream", async () => {
    const file = nextFile();
    await file.writeBytes(new ArrayBuffer(0));
    const reader = file.readableStream().getReader();
    expect((await reader.read()).done).toBe(true);
  });

  it("pipes one file into another", async () => {
    const source = nextFile();
    const destination = nextFile();
    await source.writeBytes(pattern(CHUNK * 3 + 11, 5).buffer);
    await source.readableStream().pipeTo(destination.writableStream());
    expect(destination.size).toBe(CHUNK * 3 + 11);
    expect(await destination.hash("sha256")).toBe(await source.hash("sha256"));
  });

  it("streams a file reached through a directory listing", async () => {
    const source = nextFile();
    const destination = nextFile();
    await source.writeBytes(pattern(CHUNK + 7, 3).buffer);
    const listed = (await root.list()).find((entry) => entry.uri === source.uri);
    expect(listed?.isDirectory).toBe(false);

    if (listed === undefined || listed.isDirectory) {
      return;
    }

    await listed.readableStream().pipeTo(destination.writableStream());
    expect(await destination.hash("sha256")).toBe(await source.hash("sha256"));
  });

  it("throws notFound synchronously for a missing file", () => {
    const missing = nextMissingFile();
    let caught: unknown;

    try {
      missing.readableStream();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(FileSystemError);

    if (!(caught instanceof FileSystemError)) {
      return;
    }

    expect(caught.code).toBe("notFound");
  });

  it("releases the file after cancel so it can be removed and read again", async () => {
    const file = nextFile();
    await file.writeBytes(pattern(CHUNK * 3, 9).buffer);
    const reader = file.readableStream().getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBe(CHUNK);
    await reader.cancel();
    expect((await reader.read()).done).toBe(true);
    expect(file.size).toBe(CHUNK * 3);
    await file.remove();
    expect(file.exists).toBe(false);
  });

  it("creates a missing file and truncates an existing one", async () => {
    const file = nextMissingFile();
    expect(file.exists).toBe(false);
    await writeAll(file, pattern(10, 0), 4);
    expect(file.exists).toBe(true);
    expect(Array.from(new Uint8Array(await file.bytes()))).toEqual(Array.from(pattern(10, 0)));

    await writeAll(file, new Uint8Array([1, 2, 3]), 2);
    expect(file.size).toBe(3);
    expect(Array.from(new Uint8Array(await file.bytes()))).toEqual([1, 2, 3]);
  });

  it("truncates when the stream starts, before any chunk is written", async () => {
    const file = nextFile();
    await file.writeBytes(new Uint8Array([1, 2, 3]).buffer);
    const writer = file.writableStream().getWriter();
    // `ready` does not wait for `start`; a queued write does. A zero-byte handle
    // write cannot truncate, so a size of 0 here proves `start` did it.
    await writer.write(new ArrayBuffer(0));
    expect(file.size).toBe(0);
    await writer.close();
    expect(file.size).toBe(0);
  });

  it("appends with the append option", async () => {
    const file = nextFile();
    await file.writeBytes(new Uint8Array([1, 2, 3]).buffer);
    const writer = file.writableStream({ append: true }).getWriter();
    await writer.write(new Uint8Array([4, 5]));
    await writer.write(new Uint8Array([6]).buffer);
    await writer.close();
    expect(Array.from(new Uint8Array(await file.bytes()))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("writes only the viewed bytes of a partial view", async () => {
    const file = nextFile();
    const wide = new Uint8Array([9, 1, 2, 9, 9]);
    const writer = file.writableStream().getWriter();
    await writer.write(wide.subarray(1, 3));
    await writer.write(new DataView(wide.buffer, 3, 1));
    await writer.close();
    expect(Array.from(new Uint8Array(await file.bytes()))).toEqual([1, 2, 9]);
  });

  it("errors the stream with notFound when the parent directory is missing", async () => {
    const orphan = FileSystem.file(`${root.uri}missing/child.bin`);
    const writer = orphan.writableStream().getWriter();
    expect((await rejection(writer.write(new Uint8Array([1])))).code).toBe("notFound");
    expect((await rejection(writer.closed)).code).toBe("notFound");
    expect(orphan.exists).toBe(false);
  });

  it("keeps the bytes written before abort and releases the file", async () => {
    const file = nextFile();
    const writer = file.writableStream().getWriter();
    await writer.write(new Uint8Array([1, 2]));
    await writer.abort(new Error("stop"));
    expect(file.size).toBe(2);
    await file.remove();
    expect(file.exists).toBe(false);
  });
});
