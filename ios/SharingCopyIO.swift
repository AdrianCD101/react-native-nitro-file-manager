import Darwin
import Foundation

enum SharingCopyIO {
  /// `index` is the attachment's position in the request, read only by the test fault seam.
  static func copy(_ source: URL, to destination: URL, index: Int, operation: HybridSharingOperation,
    didWrite: (Int) -> Void) throws {
    try operation.requireRunning()
    let input = Darwin.open(source.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    guard input >= 0 else { throw FileSystemError.posix("Open share source") }
    defer { Darwin.close(input) }
    var metadata = stat()
    guard fstat(input, &metadata) == 0 else { throw FileSystemError.posix("Inspect share source") }
    try FileSystemFileIO.requireRegular(metadata)
    let output = Darwin.open(destination.path, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, mode_t(0o600))
    guard output >= 0 else { throw FileSystemError.posix("Create share attachment") }
    var closed = false
    defer { if !closed { Darwin.close(output) } }
    let buffer = UnsafeMutableRawBufferPointer.allocate(byteCount: 64 * 1024, alignment: 16)
    defer { buffer.deallocate() }
    try SharingFaultSeams.shared.attachmentWillWrite(index)
    while true {
      let count = try readChunk(input, into: buffer, operation: operation)
      if count == 0 { break }
      try writeFully(output, from: buffer, count: count, operation: operation, didWrite: didWrite)
    }
    closed = true
    guard Darwin.close(output) == 0 else { throw FileSystemError.posix("Close share attachment") }
  }

  /// One `read(2)` that retries only on `EINTR`. Returns 0 at end of file.
  private static func readChunk(_ input: Int32, into buffer: UnsafeMutableRawBufferPointer,
    operation: HybridSharingOperation) throws -> Int {
    while true {
      try operation.requireRunning()
      let count = Darwin.read(input, buffer.baseAddress, buffer.count)
      if count < 0 && errno == EINTR { continue }
      guard count >= 0 else { throw FileSystemError.posix("Read share source") }
      try operation.requireRunning()
      return count
    }
  }

  /// Writes the first `count` bytes of `buffer`, retrying short writes and `EINTR`.
  private static func writeFully(_ output: Int32, from buffer: UnsafeMutableRawBufferPointer, count: Int,
    operation: HybridSharingOperation, didWrite: (Int) -> Void) throws {
    var offset = 0
    while offset < count {
      try operation.requireRunning()
      let written = Darwin.write(output, buffer.baseAddress!.advanced(by: offset), count - offset)
      if written < 0 && errno == EINTR { continue }
      guard written > 0 else { throw FileSystemError.posix("Write share attachment") }
      offset += written
      didWrite(written)
    }
  }
}
