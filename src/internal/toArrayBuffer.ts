import { FileSystemError } from "../errors/FileSystemError";

/**
 * Native byte writes take an `ArrayBuffer`. A view over its whole buffer passes that
 * buffer through without a copy. Any other view, including one over a
 * `SharedArrayBuffer`, is copied, so bytes outside the view are never written.
 */
export function toArrayBuffer(bytes: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) {
    return bytes;
  }

  if (!ArrayBuffer.isView(bytes)) {
    throw new FileSystemError(
      "invalidArgument",
      "Bytes must be an ArrayBuffer or an ArrayBuffer view such as Uint8Array",
    );
  }

  const { buffer, byteOffset, byteLength } = bytes;

  if (buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength) {
    return buffer;
  }

  return new Uint8Array(buffer, byteOffset, byteLength).slice().buffer;
}
