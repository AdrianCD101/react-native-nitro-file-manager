import Foundation
import UniformTypeIdentifiers

/// Worker-prepared original URL with access held across UIKit's asynchronous handoff.
struct OpenInSource: @unchecked Sendable {
  let access: FileSystemAccessSnapshot
  let typeIdentifier: String
  /// Test seam: counts this source's lease from capture until its last copy is released.
  private let leaseCount = OpenInLeaseCount()

  /// Acquire access and probe the original without consuming its contents.
  init(capturing captured: FileSystemAccessSnapshot, importedType: FileSystemImportedType?) throws {
    let lease = captured.lease ?? FileSystemAccessLease(root: captured.url, isDirectory: false)
    access = FileSystemAccessSnapshot(captured.url, lease: lease)
    if let importedType {
      typeIdentifier = importedType.mimeType.flatMap { UTType(mimeType: $0) }?.identifier ?? UTType.data.identifier
    } else {
      typeIdentifier = UTType(filenameExtension: captured.url.pathExtension)?.identifier ?? UTType.data.identifier
    }
    // Coordination may materialize a cloud file. Only probe readability; do not copy
    // or consume the payload, and do not retain a coordinator across UI callbacks.
    try PickerCoordinatedRead.perform(access) { readable in
      let descriptor = try FileSystemFileIO.openHandle(readable, mode: .read)
      try descriptor.close()
    }
  }
}
