import { Platform } from "react-native";
import { describe, it, expect, beforeEach, afterEach } from "react-native-harness";
import { FileSystem } from "react-native-nitro-file-manager";
import type { File, FileHandle, FileOpenMode } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

/**
 * Shared `FileHandle` suite for both runners.
 *
 * Platform split: the Android bundle is `asset:///`, so the read-only test opens the
 * bundled `harness/hello.txt` asset where iOS opens `Info.plist`.
 */
const BUNDLE_FILE = Platform.OS === "android" ? "harness/hello.txt" : "Info.plist";

function toArray(buffer: ArrayBuffer): Array<number> {
  return Array.from(new Uint8Array(buffer));
}

function bytesOf(values: Array<number>): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

describe("FileHandle", () => {
  let file: File;
  let ownFiles: Array<File>;
  let openHandles: Array<FileHandle>;
  const base = setupCacheRoot("harness-handle");
  let sequence = 0;

  function open(mode?: FileOpenMode, target: File = file): FileHandle {
    const handle = mode === undefined ? target.open() : target.open(mode);
    openHandles.push(handle);

    return handle;
  }

  beforeEach(async () => {
    ownFiles = [];
    openHandles = [];
    file = FileSystem.createFile(`${base.uri}${++sequence}.bin`);
    ownFiles.push(file);
    await file.writeBytes(bytesOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  });

  afterEach(async () => {
    for (const handle of openHandles) {
      handle.close();
    }

    await Promise.all(ownFiles.map((entry) => entry.remove({ idempotent: true })));
  });

  // Opening

  it("opens in read mode by default at offset zero", () => {
    const handle = open();
    expect(handle.isOpen).toBe(true);
    expect(handle.mode).toBe("read");
    expect(handle.getOffset()).toBe(0);
    expect(handle.getSize()).toBe(10);
  });

  it("reports the requested mode", () => {
    expect(open("read").mode).toBe("read");
    expect(open("write").mode).toBe("write");
    expect(open("readWrite").mode).toBe("readWrite");
    expect(open("append").mode).toBe("append");
    expect(open("truncate").mode).toBe("truncate");
  });

  it("preserves contents when opening in read, write, readWrite and append modes", () => {
    for (const mode of ["read", "write", "readWrite", "append"] as const) {
      open(mode).close();
      expect(file.size).toBe(10);
    }
  });

  it("starts write and readWrite modes at offset zero and append at the end", () => {
    expect(open("write").getOffset()).toBe(0);
    expect(open("readWrite").getOffset()).toBe(0);
    expect(open("append").getOffset()).toBe(10);
  });

  it("truncates existing contents on open at offset zero", () => {
    const reader = open("read");
    const handle = open("truncate");
    expect(handle.mode).toBe("truncate");
    expect(handle.getOffset()).toBe(0);
    expect(handle.getSize()).toBe(0);
    expect(file.size).toBe(0);
    expect(reader.getSize()).toBe(0);
    expect(reader.readBytes(1).byteLength).toBe(0);
  });

  it("writes replacements without the old tail in truncate mode", async () => {
    const handle = open("truncate");
    expect(() => handle.readBytes(1)).toThrow(/\bpermissionDenied:/);
    expect(handle.getOffset()).toBe(0);
    handle.writeBytes(bytesOf([100, 101]));
    expect(handle.getOffset()).toBe(2);
    expect(handle.getSize()).toBe(2);
    handle.seek(0);
    handle.writeBytes(bytesOf([102]));
    handle.close();
    expect(toArray(await file.bytes())).toEqual([102, 101]);
  });

  it("rejects opening a missing file", () => {
    const missing = FileSystem.createFile(`${base.uri}missing.bin`);

    expect(() => missing.open()).toThrow(/\bnotFound:/);
    expect(() => missing.open("write")).toThrow(/\bnotFound:/);
    expect(() => missing.open("append")).toThrow(/\bnotFound:/);
    expect(() => missing.open("truncate")).toThrow(/\bnotFound:/);
    expect(missing.exists).toBe(false);
  });

  it("rejects opening when the parent directory is missing", () => {
    const orphan = FileSystem.createFile(`${base.uri}missing/child.bin`);

    expect(() => orphan.open()).toThrow(/\bnotFound:/);
    expect(() => orphan.open("truncate")).toThrow(/\bnotFound:/);
    expect(orphan.exists).toBe(false);
  });

  it("opens independent handles on the same file", () => {
    const first = open();
    const second = open();
    expect(toArray(first.readBytes(3))).toEqual([1, 2, 3]);
    expect(second.getOffset()).toBe(0);
    expect(toArray(second.readBytes(2))).toEqual([1, 2]);
    expect(first.getOffset()).toBe(3);
    first.close();
    expect(second.isOpen).toBe(true);
    expect(toArray(second.readBytes(1))).toEqual([3]);
  });

  // Reading

  it("reads sequentially and advances the offset", () => {
    const handle = open();
    expect(toArray(handle.readBytes(4))).toEqual([1, 2, 3, 4]);
    expect(handle.getOffset()).toBe(4);
    expect(toArray(handle.readBytes(4))).toEqual([5, 6, 7, 8]);
    expect(handle.getOffset()).toBe(8);
  });

  it("returns an owning ArrayBuffer of the exact length read", () => {
    const handle = open();
    const result = handle.readBytes(3);
    expect(result instanceof ArrayBuffer).toBe(true);
    expect(result.byteLength).toBe(3);
    new Uint8Array(result)[0] = 200;
    handle.seek(0);
    expect(toArray(handle.readBytes(3))).toEqual([1, 2, 3]);
    expect(toArray(result)).toEqual([200, 2, 3]);
  });

  it("returns a short buffer at the end of the file", () => {
    const handle = open();
    handle.seek(7);
    const result = handle.readBytes(100);
    expect(toArray(result)).toEqual([8, 9, 10]);
    expect(handle.getOffset()).toBe(10);
  });

  it("returns an empty buffer at and past the end of the file", () => {
    const handle = open();
    handle.seek(10);
    expect(handle.readBytes(5).byteLength).toBe(0);
    handle.seek(1000);
    expect(handle.readBytes(5).byteLength).toBe(0);
    expect(handle.getOffset()).toBe(1000);
  });

  it("reads zero bytes without moving the offset", () => {
    const handle = open();
    handle.seek(2);
    expect(handle.readBytes(0).byteLength).toBe(0);
    expect(handle.getOffset()).toBe(2);
  });

  it("reads a large file in fixed-size chunks", async () => {
    const length = 1024 * 1024 + 3;
    const source = new Uint8Array(length);

    for (let index = 0; index < length; index++) {
      source[index] = (index * 31 + 7) & 0xff;
    }

    await file.writeBytes(source.buffer);
    const handle = open();
    expect(handle.getSize()).toBe(length);
    const result = new Uint8Array(length);
    let offset = 0;
    let chunks = 0;

    while (true) {
      const chunk = handle.readBytes(64 * 1024);

      if (chunk.byteLength === 0) {
        break;
      }

      result.set(new Uint8Array(chunk), offset);
      offset += chunk.byteLength;
      chunks++;
    }

    expect(offset).toBe(length);
    expect(chunks).toBe(17);
    expect(result.every((value, index) => value === source[index])).toBe(true);
  });

  it("sees bytes written through the File object while open", async () => {
    const handle = open();
    await file.writeBytes(bytesOf([11, 12]), { append: true });
    expect(handle.getSize()).toBe(12);
    handle.seek(10);
    expect(toArray(handle.readBytes(2))).toEqual([11, 12]);
  });

  // Writing

  it("overwrites at the current offset without truncating the tail", async () => {
    const handle = open("write");
    handle.writeBytes(bytesOf([100, 101]));
    expect(handle.getOffset()).toBe(2);
    expect(handle.getSize()).toBe(10);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([100, 101, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("extends the file when writing past the end", async () => {
    const handle = open("write");
    handle.seek(8);
    handle.writeBytes(bytesOf([20, 21, 22, 23]));
    expect(handle.getOffset()).toBe(12);
    expect(handle.getSize()).toBe(12);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23]);
  });

  it("zero-fills the gap when writing after seeking beyond the end", async () => {
    const handle = open("write");
    handle.seek(12);
    handle.writeBytes(bytesOf([42]));
    expect(handle.getSize()).toBe(13);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 42]);
  });

  it("writes an empty buffer as a no-op", async () => {
    const handle = open("write");
    handle.seek(3);
    handle.writeBytes(new ArrayBuffer(0));
    expect(handle.getOffset()).toBe(3);
    expect(handle.getSize()).toBe(10);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("does not keep a reference to the source buffer", async () => {
    const handle = open("write");
    const source = new Uint8Array([50, 51, 52]);
    handle.writeBytes(source.buffer);
    source[0] = 99;
    handle.close();
    expect(toArray(await file.bytes())).toEqual([50, 51, 52, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("reads back what it wrote in readWrite mode", () => {
    const handle = open("readWrite");
    handle.seek(4);
    handle.writeBytes(bytesOf([70, 71]));
    handle.seek(0);
    expect(toArray(handle.readBytes(10))).toEqual([1, 2, 3, 4, 70, 71, 7, 8, 9, 10]);
  });

  it("appends every write to the end of the file in append mode", async () => {
    const handle = open("append");
    handle.writeBytes(bytesOf([11]));
    expect(handle.getOffset()).toBe(11);
    handle.writeBytes(bytesOf([12, 13]));
    expect(handle.getOffset()).toBe(13);
    expect(handle.getSize()).toBe(13);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("appends even after seeking in append mode", async () => {
    const handle = open("append");
    handle.seek(0);
    expect(handle.getOffset()).toBe(0);
    handle.writeBytes(bytesOf([11]));
    expect(handle.getOffset()).toBe(11);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("makes writes visible to a File object after close", async () => {
    const handle = open("write");
    handle.writeBytes(bytesOf([104, 105]));
    handle.close();
    const other = FileSystem.createFile(file.uri);
    expect(other.size).toBe(10);
    expect(toArray(await other.bytes())).toEqual([104, 105, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  // Truncating

  it("shrinks the file to the first size bytes", () => {
    const handle = open("readWrite");
    handle.truncate(4);
    expect(handle.getSize()).toBe(4);
    expect(file.size).toBe(4);
    expect(handle.getOffset()).toBe(0);
    expect(toArray(handle.readBytes(10))).toEqual([1, 2, 3, 4]);
    handle.truncate(0);
    expect(handle.getSize()).toBe(0);
    handle.close();
    expect(file.size).toBe(0);
  });

  it("extends the file with zeros", async () => {
    const handle = open("readWrite");
    handle.truncate(14);
    expect(handle.getSize()).toBe(14);
    expect(handle.getOffset()).toBe(0);
    expect(toArray(handle.readBytes(20))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0, 0]);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0, 0]);
  });

  it("extends past 2 GiB and shrinks back without writing the gap", () => {
    // The gap is a hole, so the file passes 2 GiB without 2 GiB of data.
    const size = 2 ** 31 + 5;
    const handle = open("readWrite");
    handle.truncate(size);
    expect(handle.getSize()).toBe(size);
    handle.seek(size - 8);
    expect(toArray(handle.readBytes(16))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    handle.truncate(10);
    expect(handle.getSize()).toBe(10);
    expect(handle.getOffset()).toBe(10);
    handle.seek(0);
    expect(toArray(handle.readBytes(10))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("keeps the offset when it is inside the new size", () => {
    const handle = open("write");
    handle.seek(3);
    handle.truncate(6);
    expect(handle.getOffset()).toBe(3);
    // Past the old end but inside the new size.
    handle.seek(12);
    handle.truncate(20);
    expect(handle.getOffset()).toBe(12);
    // Exactly at the new size.
    handle.seek(5);
    handle.truncate(5);
    expect(handle.getOffset()).toBe(5);
    expect(handle.getSize()).toBe(5);
  });

  it("moves an offset past the new size to the new size", async () => {
    const handle = open("write");
    handle.seek(8);
    handle.truncate(4);
    expect(handle.getOffset()).toBe(4);
    handle.writeBytes(bytesOf([50]));
    expect(handle.getOffset()).toBe(5);
    // Past both the old end and the new size.
    handle.seek(50);
    handle.truncate(8);
    expect(handle.getOffset()).toBe(8);
    handle.writeBytes(bytesOf([51]));
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 50, 0, 0, 0, 51]);
  });

  it("writes at the new end after truncating an append handle", async () => {
    const handle = open("append");
    handle.truncate(4);
    expect(handle.getOffset()).toBe(4);
    handle.writeBytes(bytesOf([11]));
    expect(handle.getOffset()).toBe(5);
    handle.truncate(7);
    expect(handle.getOffset()).toBe(5);
    handle.writeBytes(bytesOf([12]));
    expect(handle.getOffset()).toBe(8);
    handle.close();
    expect(toArray(await file.bytes())).toEqual([1, 2, 3, 4, 11, 0, 0, 12]);
  });

  it("extends a handle opened in truncate mode", async () => {
    const handle = open("truncate");
    handle.truncate(3);
    expect(handle.getSize()).toBe(3);
    expect(handle.getOffset()).toBe(0);
    handle.writeBytes(bytesOf([7]));
    handle.close();
    expect(toArray(await file.bytes())).toEqual([7, 0, 0]);
  });

  it("shows the new size to another handle on the same file", () => {
    const reader = open("read");
    reader.seek(9);
    const writer = open("write");
    writer.truncate(3);
    expect(reader.getSize()).toBe(3);
    expect(reader.readBytes(1).byteLength).toBe(0);
    // The offset rule is per handle: the reader's offset is its own.
    expect(reader.getOffset()).toBe(9);
  });

  it("rejects truncating a read handle and leaves the file alone", () => {
    const handle = open("read");
    handle.seek(3);
    expect(() => handle.truncate(4)).toThrow(/\bpermissionDenied:/);
    expect(handle.getOffset()).toBe(3);
    expect(handle.getSize()).toBe(10);
    expect(handle.isOpen).toBe(true);
  });

  it("rejects invalid sizes and leaves the size and offset alone", () => {
    const handle = open("readWrite");
    handle.seek(3);

    for (const size of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2 ** 53,
    ]) {
      expect(() => handle.truncate(size)).toThrow(/\binvalidArgument:/);
    }

    expect(handle.getOffset()).toBe(3);
    expect(handle.getSize()).toBe(10);
  });

  // Access modes

  it("rejects writing in read mode", () => {
    const handle = open("read");
    expect(() => handle.writeBytes(bytesOf([1]))).toThrow(/\bpermissionDenied:/);
    expect(handle.getOffset()).toBe(0);
    expect(handle.isOpen).toBe(true);
  });

  it("rejects reading in write and append modes", () => {
    const writer = open("write");
    expect(() => writer.readBytes(1)).toThrow(/\bpermissionDenied:/);
    expect(writer.getOffset()).toBe(0);
    const appender = open("append");
    expect(() => appender.readBytes(1)).toThrow(/\bpermissionDenied:/);
    expect(appender.getOffset()).toBe(10);
  });

  it("opens a bundle file for reading but not for writing", () => {
    const bundleFile = FileSystem.createFile(`${FileSystem.bundleDirectory}${BUNDLE_FILE}`);
    expect(bundleFile.exists).toBe(true);
    const reader = open("read", bundleFile);
    expect(reader.getSize()).toBeGreaterThan(0);
    expect(reader.readBytes(4).byteLength).toBe(4);
    expect(() => bundleFile.open("write")).toThrow(/\bpermissionDenied:/);
    expect(() => bundleFile.open("readWrite")).toThrow(/\bpermissionDenied:/);
    expect(() => bundleFile.open("append")).toThrow(/\bpermissionDenied:/);
    expect(() => bundleFile.open("truncate")).toThrow(/\bpermissionDenied:/);
    expect(reader.getSize()).toBeGreaterThan(0);
  });

  // Seeking and validation

  it("seeks to any nonnegative offset including beyond the end", () => {
    const handle = open();
    handle.seek(9);
    expect(handle.getOffset()).toBe(9);
    expect(toArray(handle.readBytes(1))).toEqual([10]);
    handle.seek(50);
    expect(handle.getOffset()).toBe(50);
    expect(handle.getSize()).toBe(10);
    handle.seek(0);
    expect(handle.getOffset()).toBe(0);
  });

  it("writes and reads past 2 GiB in a sparse file", () => {
    // Writing after a seek past the end leaves a hole, so the file passes 2 GiB without
    // 2 GiB of data. The suite's afterEach removes it.
    const markerOffset = 2 ** 31 + 1;
    const marker = [11, 22, 33, 44, 55, 66, 77, 88, 99, 110, 121, 132, 143, 154, 165, 176];
    const end = markerOffset + marker.length;
    const writer = open("write");
    writer.seek(markerOffset);
    writer.writeBytes(bytesOf(marker));
    expect(writer.getOffset()).toBe(end);
    writer.close();
    expect(file.size).toBe(end);

    const reader = open();
    expect(reader.getSize()).toBe(end);
    reader.seek(markerOffset);
    expect(toArray(reader.readBytes(16))).toEqual(marker);
    expect(reader.getOffset()).toBe(end);
    // A read across 2^31 returns the hole as zeros, then the start of the marker.
    reader.seek(2 ** 31 - 7);
    expect(toArray(reader.readBytes(16))).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 11, 22, 33, 44, 55, 66, 77, 88,
    ]);
    // The write past 2 GiB left the original ten bytes alone.
    reader.seek(0);
    expect(toArray(reader.readBytes(10))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("rejects invalid seek offsets and keeps the current offset", () => {
    const handle = open();
    handle.seek(3);

    for (const offset of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2 ** 53,
    ]) {
      expect(() => handle.seek(offset)).toThrow(/\binvalidArgument:/);
    }

    expect(handle.getOffset()).toBe(3);
  });

  it("rejects invalid read lengths and keeps the current offset", () => {
    const handle = open();
    handle.seek(3);

    for (const length of [
      -1,
      2.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      2 ** 53,
    ]) {
      expect(() => handle.readBytes(length)).toThrow(/\binvalidArgument:/);
    }

    expect(handle.getOffset()).toBe(3);
  });

  it("accepts a read length far larger than the file", () => {
    const handle = open();
    expect(toArray(handle.readBytes(2 ** 40))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  // Lifecycle

  it("closes the handle and keeps isOpen and mode readable", () => {
    const handle = open("readWrite");
    handle.close();
    expect(handle.isOpen).toBe(false);
    expect(handle.mode).toBe("readWrite");
  });

  it("tolerates repeated close", () => {
    const handle = open();
    handle.close();
    handle.close();
    handle.close();
    expect(handle.isOpen).toBe(false);
  });

  it("rejects every byte operation on a closed handle", () => {
    const handle = open("readWrite");
    handle.close();
    expect(() => handle.getOffset()).toThrow(/\bhandleClosed:/);
    expect(() => handle.seek(0)).toThrow(/\bhandleClosed:/);
    expect(() => handle.getSize()).toThrow(/\bhandleClosed:/);
    expect(() => handle.readBytes(1)).toThrow(/\bhandleClosed:/);
    expect(() => handle.writeBytes(bytesOf([1]))).toThrow(/\bhandleClosed:/);
    expect(() => handle.truncate(0)).toThrow(/\bhandleClosed:/);
  });

  it("reports closed before validating arguments", () => {
    const handle = open();
    handle.close();
    expect(() => handle.seek(-1)).toThrow(/\bhandleClosed:/);
    expect(() => handle.readBytes(-1)).toThrow(/\bhandleClosed:/);
    expect(() => handle.truncate(-1)).toThrow(/\bhandleClosed:/);
  });

  it("does not block removing the file while a handle is open", async () => {
    const handle = open();
    await file.remove();
    expect(file.exists).toBe(false);
    expect(toArray(handle.readBytes(2))).toEqual([1, 2]);
    expect(handle.getSize()).toBe(10);
  });

  it("leaves the file intact after opening and closing many handles", () => {
    for (let index = 0; index < 300; index++) {
      const handle = file.open("readWrite");
      handle.close();
    }

    expect(file.size).toBe(10);
    const handle = open();
    expect(toArray(handle.readBytes(2))).toEqual([1, 2]);
  });
});
