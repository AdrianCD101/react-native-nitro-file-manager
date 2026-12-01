import type { FileHandle } from "../FileHandle";

/** Bytes read per pull when the reader does not supply its own buffer. */
export const READ_CHUNK_BYTE_LENGTH = 64 * 1024;

/**
 * Wrap an open read handle in a byte stream. Each pull performs one bounded
 * synchronous read; the handle closes at end of file, on `cancel`, and when a
 * read fails, so the caller never has to close it.
 */
export function createFileReadableStream(handle: FileHandle): ReadableStream<Uint8Array> {
  return new ReadableStream(new FileHandleByteSource(handle));
}

class FileHandleByteSource implements UnderlyingByteSource {
  readonly type = "bytes" as const;
  private readonly handle: FileHandle;

  constructor(handle: FileHandle) {
    this.handle = handle;
  }

  pull(controller: ReadableByteStreamController): void {
    try {
      const request = controller.byobRequest;
      const view = request === null ? null : request.view;

      if (request === null || view === null) {
        this.pullOwnChunk(controller);

        return;
      }

      const bytes = this.handle.readBytes(view.byteLength);

      if (bytes.byteLength === 0) {
        this.handle.close();
        controller.close();
        request.respond(0);

        return;
      }

      new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(new Uint8Array(bytes));
      request.respond(bytes.byteLength);
    } catch (error) {
      this.handle.close();
      throw error;
    }
  }

  cancel(): void {
    this.handle.close();
  }

  /** The default-reader path: the buffer returned by the handle becomes the chunk without a copy. */
  private pullOwnChunk(controller: ReadableByteStreamController): void {
    const bytes = this.handle.readBytes(READ_CHUNK_BYTE_LENGTH);

    if (bytes.byteLength === 0) {
      this.handle.close();
      controller.close();

      return;
    }

    controller.enqueue(new Uint8Array(bytes));
  }
}
