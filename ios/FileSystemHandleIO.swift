import Foundation
import Darwin
import NitroModules

/// Synchronous positional I/O on a descriptor owned by a `FileHandle`.
/// These run on the calling JS thread, so every operation is bounded by the
/// caller's arguments and the current file length.
enum FileSystemHandleIO {
  /// The current read/write position of `descriptor` in bytes from the start.
  static func offset(of descriptor: FileSystemDescriptor) throws -> Int {
    let position = lseek(descriptor.rawValue, 0, SEEK_CUR)
    guard position >= 0 else { throw FileSystemError.posix("Read file offset") }
    return Int(position)
  }

  /// Move the position of `descriptor` to `offset` bytes from the start.
  /// Positions past EOF are allowed, as in POSIX.
  static func seek(_ descriptor: FileSystemDescriptor, to offset: Int) throws {
    guard lseek(descriptor.rawValue, off_t(offset), SEEK_SET) >= 0 else {
      throw FileSystemError.posix("Seek file")
    }
  }

  /// Set the length of the file behind `descriptor` to `size` bytes. Shrinking
  /// drops the bytes past `size`; growing adds zeros. `ftruncate` leaves the
  /// position alone, so only a position past the new end moves, to `size`.
  /// Foundation's `FileHandle.truncate(atOffset:)` would move it every time.
  static func truncate(_ descriptor: FileSystemDescriptor, to size: Int) throws {
    while ftruncate(descriptor.rawValue, off_t(size)) != 0 {
      let code = errno
      if code == EINTR { continue }
      // The size and the access mode are checked before this call, so EINVAL
      // means this descriptor cannot be resized, not that a path is invalid.
      guard code != EINVAL else {
        throw FileSystemError(.ioError, "Truncate file: this file cannot be resized")
      }
      throw FileSystemError.posix("Truncate file", errno: code)
    }
    if try offset(of: descriptor) > size {
      try seek(descriptor, to: size)
    }
  }

  /// The current length in bytes of the file behind `descriptor`.
  static func size(of descriptor: FileSystemDescriptor) throws -> Int {
    var value = stat()
    guard fstat(descriptor.rawValue, &value) == 0 else { throw FileSystemError.posix("Read file size") }
    return Int(value.st_size)
  }

  /// Read up to `length` bytes from the current offset into a new owning
  /// `ArrayBuffer`. The allocation is bounded by the bytes left before EOF, so
  /// a huge `length` never reserves memory the file cannot fill. Returns a
  /// shorter buffer at EOF and an empty one at or past it.
  static func read(from descriptor: FileSystemDescriptor, length: Int) throws -> ArrayBuffer {
    let remaining = try size(of: descriptor) - offset(of: descriptor)
    let capacity = min(length, max(remaining, 0))
    guard capacity > 0 else { return ArrayBuffer.allocate(size: 0) }
    let buffer = ArrayBuffer.allocate(size: capacity)
    var filled = 0
    while filled < capacity {
      let count = Darwin.read(descriptor.rawValue, buffer.data.advanced(by: filled), capacity - filled)
      if count < 0 {
        if errno == EINTR { continue }
        throw FileSystemError.posix("Read file")
      }
      if count == 0 { break }
      filled += count
    }
    guard filled < capacity else { return buffer }
    // The file shrank between the size check and the read: return exactly what was read.
    let exact = ArrayBuffer.allocate(size: filled)
    if filled > 0 { exact.data.update(from: buffer.data, count: filled) }
    return exact
  }

  /// Write every byte of `contents` to `descriptor` at the current offset. The
  /// buffer is borrowed from JS and only valid for this synchronous call, so
  /// nothing is retained.
  static func write(_ contents: ArrayBuffer, to descriptor: FileSystemDescriptor) throws {
    let total = contents.size
    var written = 0
    while written < total {
      let count = Darwin.write(descriptor.rawValue, contents.data.advanced(by: written), total - written)
      if count < 0 {
        if errno == EINTR { continue }
        throw FileSystemError.posix("Write file")
      }
      guard count > 0 else { throw FileSystemError(.ioError, "Write made no progress") }
      written += count
    }
  }
}
