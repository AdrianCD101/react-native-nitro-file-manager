// oxlint-disable-next-line no-unused-vars -- Resolves the public JSDoc link.
import type { File } from "../File";

/**
 * Access mode for {@linkcode File.open}.
 * `read` permits reads, `write` permits writes, and `read-write` permits both.
 * These modes start at byte zero without truncating existing contents.
 * `append` permits writes and starts at the end of the file; every write lands at the
 * end regardless of `seek`, as with POSIX `O_APPEND`.
 * `truncate` permits writes, clears existing contents on open, and starts at byte zero.
 * Reading through a write, append, or truncate handle throws `permissionDenied`.
 * Opening never creates the file; a missing file throws `notFound`.
 */
export type FileOpenMode = "read" | "write" | "read-write" | "append" | "truncate";
