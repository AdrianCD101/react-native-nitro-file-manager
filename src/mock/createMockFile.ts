import { File } from "../File";
import type { EntryMetadata } from "./createMockEntry";
import { createMockEntry } from "./createMockEntry";
import { mockAsync, mockCancellableAsync, mockSync } from "./mockMethod";

/** Independent Jest mock of {@linkcode File}; configure I/O, streams included, before use. */
export function createMockFile(
  uri: string,
  overrides: Partial<EntryMetadata & Pick<File, "size" | "type">> = {},
): jest.Mocked<File> {
  const file: jest.Mocked<File> = Object.assign(createMockEntry(uri, false, overrides), {
    isDirectory: false as const,
    size: overrides.size,
    type: overrides.type,
    create: mockSync<File["create"]>("File.create"),
    open: mockSync<File["open"]>("File.open"),
    text: mockAsync<File["text"]>("File.text"),
    base64: mockAsync<File["base64"]>("File.base64"),
    bytes: mockAsync<File["bytes"]>("File.bytes"),
    writeText: mockAsync<File["writeText"]>("File.writeText"),
    writeBase64: mockAsync<File["writeBase64"]>("File.writeBase64"),
    writeBytes: mockAsync<File["writeBytes"]>("File.writeBytes"),
    hash: mockCancellableAsync<File["hash"]>("File.hash", (_algorithm, options) => options?.signal),
    captureDate: mockAsync<File["captureDate"]>("File.captureDate"),
    captureLocation: mockAsync<File["captureLocation"]>("File.captureLocation"),
    contentUri: mockSync<File["contentUri"]>("File.contentUri"),
    readableStream: mockSync<File["readableStream"]>("File.readableStream"),
    writableStream: mockSync<File["writableStream"]>("File.writableStream"),
  });

  // Last, once every member is an own mock: assigning through the class's getters would throw.
  Object.setPrototypeOf(file, File.prototype);

  return file;
}
