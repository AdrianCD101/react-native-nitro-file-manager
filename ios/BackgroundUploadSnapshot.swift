import Foundation

/// Writes the snapshot of a background upload: the whole request body `upload` would send for
/// the same options, the file's bytes or the finished multipart form, built as `upload` builds
/// it. The source is read only here; once the snapshot is complete it may change or go away.
enum BackgroundUploadSnapshot {
  /// Writes `record`'s snapshot from `source` and returns the record with its size and content
  /// type. A failure leaves no snapshot. `beforeRead` runs before each chunk, so a cancel lands soon.
  /// - Throws: `notFound` for a missing source, the source's read failure, or `ioError` with a
  ///   fixed message when the snapshot cannot be written: no path of the library's storage reaches JS.
  static func write(
    _ record: StoredBackgroundUpload, from source: FileSystemAccessSnapshot, beforeRead: () throws -> Void
  ) throws -> StoredBackgroundUpload {
    try beforeRead()
    let staging: URL
    do {
      staging = try BackgroundUploadStore.stagingFile(named: record.snapshotName)
    } catch {
      throw writeFailure
    }
    do {
      let contentType = try source.withAccess { url -> String in
        guard try FileSystemFileIO.metadata(url) != nil else {
          throw FileSystemError(.notFound, "The file to upload does not exist")
        }
        guard let form = record.form else {
          try copy(url, to: staging, beforeRead: beforeRead)
          return record.fileContentType
        }
        let body = try MultipartBody.write(
          file: url, fileName: record.fileName, fileContentType: record.fileContentType,
          fieldName: form.fieldName, fields: form.fields, beforeRead: beforeRead, into: staging)
        return body.contentType
      }
      let snapshot = BackgroundUploadStore.snapshotFile(named: record.snapshotName)
      try? FileManager.default.removeItem(at: snapshot)
      try FileManager.default.moveItem(at: staging, to: snapshot)
      BackgroundUploadStore.protect(snapshot)
      var written = record
      written.snapshotSize = try FileSystemFileIO.metadata(snapshot).map { Int64($0.st_size) } ?? 0
      written.bodyContentType = contentType
      return written
    } catch {
      try? FileManager.default.removeItem(at: staging)
      let failure = FileSystemError.convert(error)
      // A write or move error describes the snapshot's file; a read error the caller's own.
      let namesSnapshot = failure.message.contains(record.snapshotName)
        || failure.message.contains("background-upload-snapshots")
      throw namesSnapshot ? writeFailure : failure
    }
  }

  /// The error of a snapshot file that cannot be created or written.
  private static var writeFailure: FileSystemError {
    FileSystemError(.ioError, "Cannot write the upload's snapshot")
  }

  /// Copies the file's bytes into `output`.
  private static func copy(_ file: URL, to output: URL, beforeRead: () throws -> Void) throws {
    guard FileManager.default.createFile(
      atPath: output.path, contents: nil,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]),
      let handle = try? FileHandle(forWritingTo: output) else {
      throw writeFailure
    }
    defer { try? handle.close() }
    try FileSystemFileIO.forEachChunk(file, beforeRead: beforeRead) { chunk in
      do {
        try handle.write(contentsOf: Data(chunk))
      } catch {
        throw writeFailure
      }
    }
  }
}
