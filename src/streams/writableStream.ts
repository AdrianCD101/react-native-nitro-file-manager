import { FileSystemError } from "../errors/FileSystemError";
import type { File } from "../File";
import type { FileHandle } from "../FileHandle";
import type { WriteOptions } from "../types/WriteOptions";

/** Starting writes zero bytes to create or truncate the file as `writeBytes` does. */
export function createFileWritableStream(
  file: File,
  options: WriteOptions | undefined,
): WritableStream<ArrayBuffer | ArrayBufferView> {
  return new WritableStream(new FileHandleSink(file, options));
}

class FileHandleSink implements UnderlyingSink<ArrayBuffer | ArrayBufferView> {
  private readonly file: File;
  private readonly options: WriteOptions | undefined;
  private handle: FileHandle | undefined;

  constructor(file: File, options: WriteOptions | undefined) {
    this.file = file;
    this.options = options;
  }

  async start(): Promise<void> {
    await this.file.writeBytes(new ArrayBuffer(0), this.options);
    this.handle = this.file.open(this.options?.append === true ? "append" : "write");
  }

  /** A throw errors the stream without a later `abort`, so the handle is released first. */
  write(chunk: ArrayBuffer | ArrayBufferView): void {
    if (this.handle === undefined) {
      throw new FileSystemError("handleClosed", "The stream has not opened its file");
    }

    try {
      this.handle.writeBytes(chunk);
    } catch (error) {
      this.handle.close();
      throw error;
    }
  }

  close(): void {
    this.handle?.close();
  }

  abort(): void {
    this.handle?.close();
  }
}
