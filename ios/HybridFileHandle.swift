import Foundation
import Darwin
import NitroModules

/// JS thread only; `deinit` merely closes a leaked descriptor.
final class HybridFileHandle: HybridFileHandleSpec {
  /// Lets the VM collect leaked handles; generous, since descriptors are the scarce resource.
  private static let openHandleMemorySize = 16 * 1024

  private var descriptor: FileSystemDescriptor?
  private var access: FileSystemAccessSnapshot?
  let mode: FileOpenMode

  init(descriptor: FileSystemDescriptor, mode: FileOpenMode, access: FileSystemAccessSnapshot) {
    self.descriptor = descriptor
    self.access = access
    self.mode = mode
    super.init()
  }

  deinit {
    try? descriptor?.close()
  }

  var isOpen: Bool { descriptor != nil }

  var memorySize: Int { descriptor == nil ? 0 : Self.openHandleMemorySize }

  private func openDescriptor() throws -> FileSystemDescriptor {
    guard let descriptor else { throw FileSystemError(.handleClosed, "The file handle is closed") }
    return descriptor
  }

  private func requireWriteMode() throws {
    guard mode != .read else {
      throw FileSystemError(.permissionDenied, "The file handle was not opened for writing")
    }
  }

  func getOffset() throws -> Double {
    let descriptor = try openDescriptor()
    return try Double(FileSystemHandleIO.offset(of: descriptor))
  }

  func seek(offset: Double) throws {
    let descriptor = try openDescriptor()
    let position = try FileSystemByteCount.parse(offset, describedAs: "offset")
    try FileSystemHandleIO.seek(descriptor, to: position)
  }

  func getSize() throws -> Double {
    let descriptor = try openDescriptor()
    return try Double(FileSystemHandleIO.size(of: descriptor))
  }

  func readBytes(length: Double) throws -> ArrayBuffer {
    let descriptor = try openDescriptor()
    guard mode == .read || mode == .readwrite else {
      throw FileSystemError(.permissionDenied, "The file handle was not opened for reading")
    }
    let count = try FileSystemByteCount.parse(length, describedAs: "length")
    return try FileSystemHandleIO.read(from: descriptor, length: count)
  }

  func writeBytes(bytes: ArrayBuffer) throws {
    let descriptor = try openDescriptor()
    try requireWriteMode()
    try FileSystemHandleIO.write(bytes, to: descriptor)
  }

  func truncate(size: Double) throws {
    let descriptor = try openDescriptor()
    try requireWriteMode()
    let length = try FileSystemByteCount.parse(size, describedAs: "size")
    try FileSystemHandleIO.truncate(descriptor, to: length)
  }

  func close() throws {
    guard let descriptor else { return }
    self.descriptor = nil
    defer { access = nil }
    try descriptor.close()
  }
}
