import type { FileHandle } from "../FileHandle";

export const READ_CHUNK_BYTE_LENGTH = 64 * 1024;

/** The stream owns `handle`: it closes at end of file, on `cancel`, and when a read fails. */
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

  /** The handle's buffer becomes the chunk without a copy. */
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
