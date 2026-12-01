import Foundation
import UniformTypeIdentifiers

struct PickerConfiguration: @unchecked Sendable {
  let types: [UTType]
  let filters: [String]
  let isDirectory: Bool
  let mode: PickMode
  let allowsMultiple: Bool
  let initial: FileSystemAccessSnapshot?
  /// The staged or original URL an export chooser offers; nil for open/import choosers.
  var exporting: URL?

  init(file request: PickFileRequest?, multiple: Bool) throws {
    let filters = try PickerMimeType.validate(request?.types)
    self.filters = filters
    types = try PickerMimeType.uniformTypes(filters)
    isDirectory = false
    mode = request?.mode ?? .copy
    allowsMultiple = multiple
    initial = try Self.initial(request?.initialDirectory?.resolve())
  }

  init(directory request: PickDirectoryRequest?) throws {
    filters = []
    types = [.folder]
    isDirectory = true
    mode = .open
    allowsMultiple = false
    initial = try Self.initial(request?.initialDirectory?.resolve())
  }

  /// Validates the hint before any staging; the URL to export is attached once staging exists.
  init(export request: ExportFileRequest?) throws {
    filters = []
    types = []
    isDirectory = false
    mode = .copy
    allowsMultiple = false
    initial = try Self.initial(request?.initialDirectory?.resolve())
  }

  private static func initial(_ entry: (any HybridFileSystemEntrySpec)?) throws -> FileSystemAccessSnapshot? {
    guard let entry else { return nil }
    guard let directory = entry as? HybridDirectory else {
      throw FileSystemError(.invalidArgument, "initialDirectory must be a Directory from this library")
    }
    return directory.snapshot
  }
}
