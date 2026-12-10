import type { FileHandle } from "../FileHandle";
import { mockSync } from "./mockMethod";

/**
 * Independent Jest mock of {@linkcode FileHandle}. Offset, size, seek, truncate and byte methods
 * need configuration; `close` is a no-op, and no open, close or offset state is simulated.
 */
export function createMockFileHandle(
  overrides: Partial<Pick<FileHandle, "isOpen" | "mode">> = {},
): jest.Mocked<FileHandle> {
  return {
    isOpen: overrides.isOpen ?? true,
    mode: overrides.mode ?? "read",
    getOffset: mockSync<FileHandle["getOffset"]>("FileHandle.getOffset"),
    seek: mockSync<FileHandle["seek"]>("FileHandle.seek"),
    getSize: mockSync<FileHandle["getSize"]>("FileHandle.getSize"),
    readBytes: mockSync<FileHandle["readBytes"]>("FileHandle.readBytes"),
    writeBytes: mockSync<FileHandle["writeBytes"]>("FileHandle.writeBytes"),
    truncate: mockSync<FileHandle["truncate"]>("FileHandle.truncate"),
    close: jest.fn<void, []>(() => {}),
  };
}
