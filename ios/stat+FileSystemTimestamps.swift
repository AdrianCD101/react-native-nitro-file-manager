import Darwin

extension stat {
  /// Last modification time in milliseconds since the Unix epoch.
  var fileSystemModificationTime: Double {
    Double(st_mtimespec.tv_sec) * 1000 + Double(st_mtimespec.tv_nsec) / 1_000_000
  }

  /// Creation time in milliseconds since the Unix epoch.
  var fileSystemCreationTime: Double {
    Double(st_birthtimespec.tv_sec) * 1000 + Double(st_birthtimespec.tv_nsec) / 1_000_000
  }

  var fileSystemIsDirectory: Bool { st_mode & mode_t(S_IFMT) == mode_t(S_IFDIR) }
  var fileSystemIsRegular: Bool { st_mode & mode_t(S_IFMT) == mode_t(S_IFREG) }
}
