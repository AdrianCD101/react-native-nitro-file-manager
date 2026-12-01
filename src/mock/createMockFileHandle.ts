import type { FileHandle } from "../FileHandle";
import { mockSync } from "./mockMethod";

/**
 * Create an independent Jest mock of {@linkcode FileHandle}.
 * Every access mode, including `truncate`, can be configured; opening effects are not simulated.
 * Offset, size, seek, truncate, and byte operations require configuration; close is a no-op without lifecycle simulation.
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
    // No close state, offset advancement, or native handle semantics are simulated.
    close: jest.fn<void, []>(() => {}),
  };
}
