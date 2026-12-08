import {
  ReadableStream as PolyfillReadableStream,
  WritableStream as PolyfillWritableStream,
} from "web-streams-polyfill";

import { FileSystemError } from "../../../src/errors/FileSystemError";
import { File } from "../../../src/File";
import type { File as FileSpec } from "../../../src/specs/File.nitro";
import type { FileHandle as FileHandleSpec } from "../../../src/specs/FileHandle.nitro";
import type { FileOpenMode } from "../../../src/types/FileOpenMode";
import type { WriteOptions } from "../../../src/types/WriteOptions";

/**
 * The stream layer is tested over an in-memory stand-in for the native file and
 * handle. Jest's React Native environment has no WHATWG streams, so the polyfill
 * is installed as globals for the duration of this file, the way an app would.
 */

const CHUNK = 64 * 1024;

type StreamGlobal = typeof PolyfillReadableStream | typeof PolyfillWritableStream | undefined;

function defineGlobal(name: "ReadableStream" | "WritableStream", value: StreamGlobal): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

beforeAll(() => {
  defineGlobal("ReadableStream", PolyfillReadableStream);
  defineGlobal("WritableStream", PolyfillWritableStream);
});

afterAll(() => {
  defineGlobal("ReadableStream", undefined);
  defineGlobal("WritableStream", undefined);
});

/** A `jest.fn` whose argument tuple and return type come from the spec method it stands in for. */
function stub<M extends (...args: Array<never>) => void>(
  implementation: (...args: Parameters<M>) => ReturnType<M>,
): jest.Mock<ReturnType<M>, Parameters<M>> {
  return jest.fn<ReturnType<M>, Parameters<M>>(implementation);
}

const nativeFailure = (code: string) => new Error(`${code}: native detail`);

function unavailable(name: string): () => never {
  return () => {
    throw new Error(`${name} is not part of this test`);
  };
}

/** The bytes behind a stand-in file, shared by its handles so writes are observable. */
interface Store {
  bytes: Uint8Array;
}

function memoryHandle(store: Store, mode: FileOpenMode): jest.Mocked<FileHandleSpec> {
  let offset = mode === "append" ? store.bytes.length : 0;
  let isOpen = true;

  const handle: jest.Mocked<FileHandleSpec> = {
    __type: "HybridObject<FileHandle>",
    name: "FileHandle",
    toString: stub<FileHandleSpec["toString"]>(() => "[HybridObject FileHandle]"),
    equals: stub<FileHandleSpec["equals"]>(() => false),
    dispose: stub<FileHandleSpec["dispose"]>(() => {}),
    get isOpen() {
      return isOpen;
    },
    mode,
    getOffset: stub<FileHandleSpec["getOffset"]>(() => offset),
    seek: stub<FileHandleSpec["seek"]>((next) => {
      offset = next;
    }),
    getSize: stub<FileHandleSpec["getSize"]>(() => store.bytes.length),
    truncate: stub<FileHandleSpec["truncate"]>(unavailable("FileHandle.truncate")),
    readBytes: stub<FileHandleSpec["readBytes"]>((length) => {
      if (!isOpen) {
        throw nativeFailure("handleClosed");
      }

      const chunk = store.bytes.slice(offset, offset + length);
      offset += chunk.length;

      return chunk.buffer;
    }),
    writeBytes: stub<FileHandleSpec["writeBytes"]>((bytes) => {
      if (!isOpen) {
        throw nativeFailure("handleClosed");
      }

      const incoming = new Uint8Array(bytes);
      const at = mode === "append" ? store.bytes.length : offset;
      const grown = new Uint8Array(Math.max(store.bytes.length, at + incoming.length));
      grown.set(store.bytes);
      grown.set(incoming, at);
      store.bytes = grown;
      offset = at + incoming.length;
    }),
    close: stub<FileHandleSpec["close"]>(() => {
      isOpen = false;
    }),
  };

  return handle;
}

interface MemoryFile {
  file: File;
  native: jest.Mocked<FileSpec>;
  store: Store;
  handles: Array<jest.Mocked<FileHandleSpec>>;
}

function memoryFile(initial: Array<number> = []): MemoryFile {
  const store: Store = { bytes: new Uint8Array(initial) };
  const handles: Array<jest.Mocked<FileHandleSpec>> = [];

  const native: jest.Mocked<FileSpec> = {
    __type: "HybridObject<File>",
    name: "File",
    toString: stub<FileSpec["toString"]>(() => "[HybridObject File]"),
    equals: stub<FileSpec["equals"]>(() => false),
    dispose: stub<FileSpec["dispose"]>(() => {}),
    uri: "file:///root/a.bin",
    basename: "a.bin",
    exists: true,
    isDirectory: false,
    modificationTime: 1,
    parentUri: "file:///root/",
    size: store.bytes.length,
    type: undefined,
    create: stub<FileSpec["create"]>(unavailable("create")),
    info: stub<FileSpec["info"]>(unavailable("info")),
    remove: stub<FileSpec["remove"]>(unavailable("remove")),
    copy: stub<FileSpec["copy"]>(unavailable("copy")),
    move: stub<FileSpec["move"]>(unavailable("move")),
    rename: stub<FileSpec["rename"]>(unavailable("rename")),
    watch: stub<FileSpec["watch"]>(unavailable("watch")),
    touch: stub<FileSpec["touch"]>(unavailable("touch")),
    contentUri: stub<FileSpec["contentUri"]>(unavailable("contentUri")),
    open: stub<FileSpec["open"]>((mode) => {
      const handle = memoryHandle(store, mode ?? "read");
      handles.push(handle);

      return handle;
    }),
    openSequential: stub<FileSpec["openSequential"]>(() => {
      const handle = memoryHandle(store, "read");
      handles.push(handle);

      return handle;
    }),
    text: stub<FileSpec["text"]>(unavailable("text")),
    base64: stub<FileSpec["base64"]>(unavailable("base64")),
    bytes: stub<FileSpec["bytes"]>(unavailable("bytes")),
    writeText: stub<FileSpec["writeText"]>(unavailable("writeText")),
    writeBase64: stub<FileSpec["writeBase64"]>(unavailable("writeBase64")),
    writeBytes: stub<FileSpec["writeBytes"]>(async (bytes, options?: WriteOptions) => {
      const incoming = new Uint8Array(bytes);

      if (options?.append === true) {
        const grown = new Uint8Array(store.bytes.length + incoming.length);
        grown.set(store.bytes);
        grown.set(incoming, store.bytes.length);
        store.bytes = grown;
      } else {
        store.bytes = incoming.slice();
      }
    }),
    hash: stub<FileSpec["hash"]>(unavailable("hash")),
  };

  return { file: File.fromNative(native), native, store, handles };
}

function pattern(length: number): Array<number> {
  return Array.from({ length }, (_, index) => (index * 31 + 7) & 0xff);
}

/** Run a synchronous call that must throw a `FileSystemError` and return it. */
function thrown(call: () => void): FileSystemError {
  try {
    call();
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("expected a throw");
}

async function rejection(promise: Promise<unknown>): Promise<FileSystemError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FileSystemError) {
      return error;
    }

    throw new Error(`expected a FileSystemError, got ${String(error)}`, { cause: error });
  }

  throw new Error("expected a rejection");
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Array<Uint8Array>> {
  const reader = stream.getReader();
  const chunks: Array<Uint8Array> = [];

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      return chunks;
    }

    chunks.push(value);
  }
}

describe("File.readableStream", () => {
  it("reads 64 KiB chunks and closes the handle at end of file", async () => {
    const length = CHUNK * 2 + 5;
    const { file, native, handles } = memoryFile(pattern(length));
    const chunks = await readAll(file.readableStream());
    expect(native.openSequential).toHaveBeenCalledTimes(1);
    expect(native.open).not.toHaveBeenCalled();
    expect(chunks.map((chunk) => chunk.byteLength)).toEqual([CHUNK, CHUNK, 5]);
    const joined = new Uint8Array(length);
    let offset = 0;

    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    expect(Array.from(joined)).toEqual(pattern(length));
    expect(handles).toHaveLength(1);
    expect(handles[0]?.readBytes).toHaveBeenCalledTimes(4);
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("fills the buffers of a BYOB reader and closes the handle at end of file", async () => {
    const { file, handles } = memoryFile(pattern(2500));
    const reader = file.readableStream().getReader({ mode: "byob" });
    const sizes: Array<number> = [];
    const received: Array<number> = [];

    while (true) {
      const { done, value } = await reader.read(new Uint8Array(1000));

      if (done) {
        break;
      }

      sizes.push(value.byteLength);
      received.push(...value);
    }

    expect(sizes).toEqual([1000, 1000, 500]);
    expect(received).toEqual(pattern(2500));
    expect(handles[0]?.readBytes).toHaveBeenCalledWith(1000);
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("fills a BYOB view at its byte offset and leaves the rest of its buffer untouched", async () => {
    const source = pattern(2500);
    const { file, handles } = memoryFile(source);
    const reader = file.readableStream().getReader({ mode: "byob" });
    const buffer = new Uint8Array(1024).fill(0xee).buffer;
    const result = await reader.read(new Uint8Array(buffer, 7, 1000));
    await reader.cancel();

    if (result.done) {
      throw new Error("expected bytes before the end of the file");
    }

    const expected = new Uint8Array(1024).fill(0xee);
    expected.set(source.slice(0, 1000), 7);
    // A BYOB read may transfer the buffer, so the bytes are checked through the returned view.
    expect(result.value.byteOffset).toBe(7);
    expect(result.value.byteLength).toBe(1000);
    expect(Array.from(new Uint8Array(result.value.buffer))).toEqual(Array.from(expected));
    expect(handles[0]?.readBytes).toHaveBeenCalledWith(1000);
  });

  it("closes the handle on cancel", async () => {
    const { file, handles } = memoryFile(pattern(CHUNK * 3));
    const reader = file.readableStream().getReader();
    const first = await reader.read();
    expect(first.value?.byteLength).toBe(CHUNK);
    await reader.cancel();
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
    expect(handles[0]?.isOpen).toBe(false);
  });

  it("errors the stream with a FileSystemError and closes the handle when a read fails", async () => {
    const { file, handles } = memoryFile(pattern(CHUNK * 2));
    const reader = file.readableStream().getReader();
    await reader.read();
    handles[0]?.readBytes.mockImplementation(() => {
      throw nativeFailure("ioError");
    });
    const error = await rejection(reader.read());
    expect(error.code).toBe("ioError");
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
    expect((await rejection(reader.closed)).code).toBe("ioError");
  });

  it("opens the file synchronously and throws notFound when it is missing", () => {
    const { file, native } = memoryFile();
    native.openSequential.mockImplementation(() => {
      throw nativeFailure("notFound");
    });
    expect(thrown(() => file.readableStream()).code).toBe("notFound");
  });

  it("throws before opening the file when ReadableStream is unavailable", () => {
    const { file, native } = memoryFile(pattern(4));
    defineGlobal("ReadableStream", undefined);
    let error: FileSystemError;

    try {
      error = thrown(() => file.readableStream());
    } finally {
      defineGlobal("ReadableStream", PolyfillReadableStream);
    }

    expect(error.code).toBe("unknown");
    expect(error.message).toContain("web-streams-polyfill");
    expect(native.openSequential).not.toHaveBeenCalled();
  });
});

describe("File.writableStream", () => {
  it("truncates through writeBytes, writes chunks in order, and closes the handle", async () => {
    const { file, native, store, handles } = memoryFile([9, 9, 9, 9, 9, 9]);
    const writer = file.writableStream().getWriter();
    await writer.write(new Uint8Array([1, 2]));
    await writer.write(new Uint8Array([3]).buffer);
    const wide = new Uint8Array([0, 4, 5, 0]);
    await writer.write(wide.subarray(1, 3));
    await writer.close();
    expect(native.writeBytes).toHaveBeenCalledTimes(1);
    const [emptyBuffer, options] = native.writeBytes.mock.calls[0] ?? [];
    expect(emptyBuffer?.byteLength).toBe(0);
    expect(options).toBeUndefined();
    expect(native.open).toHaveBeenCalledWith("write");
    expect(Array.from(store.bytes)).toEqual([1, 2, 3, 4, 5]);
    const handle = handles[0];
    expect(handle?.writeBytes).toHaveBeenCalledTimes(3);

    for (const [bytes] of handle?.writeBytes.mock.calls ?? []) {
      expect(bytes).toBeInstanceOf(ArrayBuffer);
    }

    expect(handle?.writeBytes.mock.calls[2]?.[0].byteLength).toBe(2);
    expect(handle?.close).toHaveBeenCalledTimes(1);
  });

  it("passes a whole-buffer view through without copying", async () => {
    const { file, handles } = memoryFile();
    const writer = file.writableStream().getWriter();
    const chunk = new Uint8Array([1, 2, 3]);
    await writer.write(chunk);
    expect(handles[0]?.writeBytes.mock.calls[0]?.[0]).toBe(chunk.buffer);
    await writer.close();
  });

  it("forwards append to the whole-file write and opens in append mode", async () => {
    const { file, native, store } = memoryFile([1, 2, 3]);
    const writer = file.writableStream({ append: true }).getWriter();
    await writer.write(new Uint8Array([4, 5]));
    await writer.close();
    expect(native.writeBytes).toHaveBeenCalledWith(expect.any(ArrayBuffer), { append: true });
    expect(native.open).toHaveBeenCalledWith("append");
    expect(Array.from(store.bytes)).toEqual([1, 2, 3, 4, 5]);
  });

  it("errors the stream when the whole-file write fails and never opens a handle", async () => {
    const { file, native } = memoryFile();
    native.writeBytes.mockRejectedValue(nativeFailure("notFound"));
    const writer = file.writableStream().getWriter();
    expect((await rejection(writer.write(new Uint8Array([1])))).code).toBe("notFound");
    expect((await rejection(writer.closed)).code).toBe("notFound");
    expect(native.open).not.toHaveBeenCalled();
  });

  it("rejects a chunk that is not binary with invalidArgument and closes the handle", async () => {
    const { file, handles } = memoryFile();
    const stream: WritableStream<unknown> = file.writableStream();
    const writer = stream.getWriter();
    const error = await rejection(writer.write("text"));
    expect(error.code).toBe("invalidArgument");
    expect(handles[0]?.writeBytes).not.toHaveBeenCalled();
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("errors the stream with a FileSystemError and closes the handle when a write fails", async () => {
    const { file, handles } = memoryFile();
    const writer = file.writableStream().getWriter();
    // `ready` settles before `start` runs, so a first write is what guarantees the handle exists.
    await writer.write(new Uint8Array([1]));
    handles[0]?.writeBytes.mockImplementation(() => {
      throw nativeFailure("ioError");
    });
    expect((await rejection(writer.write(new Uint8Array([2])))).code).toBe("ioError");
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
  });

  it("closes the handle on abort and keeps the bytes already written", async () => {
    const { file, store, handles } = memoryFile();
    const writer = file.writableStream().getWriter();
    await writer.write(new Uint8Array([1, 2]));
    await writer.abort(new Error("stop"));
    expect(handles[0]?.close).toHaveBeenCalledTimes(1);
    expect(Array.from(store.bytes)).toEqual([1, 2]);
  });

  it("throws before touching the file when WritableStream is unavailable", () => {
    const { file, native } = memoryFile();
    defineGlobal("WritableStream", undefined);
    let error: FileSystemError;

    try {
      error = thrown(() => file.writableStream());
    } finally {
      defineGlobal("WritableStream", PolyfillWritableStream);
    }

    expect(error.code).toBe("unknown");
    expect(native.writeBytes).not.toHaveBeenCalled();
  });
});
