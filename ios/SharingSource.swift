import Foundation

/// Immutable location/type snapshot; provider metadata and all I/O stay on the worker.
struct SharingSource: @unchecked Sendable {
  let access: FileSystemAccessSnapshot
  let mimeType: String?
  let name: String

  init(_ spec: any HybridFileSpec, index: Int) throws {
    guard let file = spec as? HybridFile else {
      throw FileSystemError(.invalidArgument, "Expected files created by this library")
    }
    access = file.snapshot
    mimeType = file.type
    let candidate = access.url.lastPathComponent
    name = Self.isPresentableName(candidate) ? candidate : "shared-file-\(index + 1)"
  }

  /// A name the receiving app can store as a single, non-empty path component.
  private static func isPresentableName(_ candidate: String) -> Bool {
    guard !candidate.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
    guard candidate != ".", candidate != ".." else { return false }
    guard candidate.utf8.count <= 255 else { return false }
    guard !candidate.contains("/"), !candidate.contains("\\") else { return false }
    return !candidate.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) })
  }

  func estimatedSize() -> Double? {
    // An unavailable estimate is normal; the coordinated copy reports real failures.
    try? access.withAccess { try FileSystemFileIO.metadata($0).map { Double($0.st_size) } }
  }
}
