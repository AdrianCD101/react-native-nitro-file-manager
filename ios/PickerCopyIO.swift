import Darwin
import Foundation

enum PickerCopyIO {
  static func copy(_ source: URL, to destination: URL, operation: HybridPickerOperation) throws {
    try operation.requireRunning()
    let input = Darwin.open(source.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    guard input >= 0 else { throw FileSystemError.posix("Open picker source") }
    defer { Darwin.close(input) }
    var info = stat()
    guard fstat(input, &info) == 0 else { throw FileSystemError.posix("Inspect picker source") }
    try FileSystemFileIO.requireRegular(info)
    try operation.requireRunning()
    let output = Darwin.open(destination.path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, mode_t(0o600))
    guard output >= 0 else { throw FileSystemError.posix("Create picker import") }
    let ordinal = PickerTestSeams.shared.sinkOpened()
    var closed = false
    defer { if !closed { Darwin.close(output) } }
    let buffer = UnsafeMutableRawBufferPointer.allocate(byteCount: 64 * 1024, alignment: 16)
    defer { buffer.deallocate() }
    while true {
      try operation.requireRunning()
      let count = Darwin.read(input, buffer.baseAddress, buffer.count)
      if count < 0 && errno == EINTR { continue }
      guard count >= 0 else { throw FileSystemError.posix("Read picker source") }
      try operation.requireRunning()
      if count == 0 { break }
      try PickerTestSeams.shared.beforeWrite(sinkOrdinal: ordinal)
      try writeAll(output, from: buffer, count: count, operation: operation)
    }
    try operation.requireRunning()
    closed = true
    guard Darwin.close(output) == 0 else { throw FileSystemError.posix("Close picker import") }
  }

  private static func writeAll(_ output: Int32, from buffer: UnsafeMutableRawBufferPointer, count: Int,
    operation: HybridPickerOperation) throws {
    var offset = 0
    while offset < count {
      try operation.requireRunning()
      let written = Darwin.write(output, buffer.baseAddress!.advanced(by: offset), count - offset)
      if written < 0 && errno == EINTR { continue }
      guard written > 0 else { throw FileSystemError.posix("Write picker import") }
      offset += written
    }
  }
}
