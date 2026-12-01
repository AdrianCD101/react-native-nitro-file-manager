/// Where a download's bytes go, as far as it is known before the reply.
enum DownloadTarget {
  /// A File destination: the exact target.
  case exactFile(FileSystemAccessSnapshot)
  /// A Directory destination: the reply names the file.
  case namedInFolder(FileSystemAccessSnapshot)
  /// A resumed download: the folder, destination name and partial file the first reply settled.
  case resumed(DownloadResumeData, folder: FileSystemAccessSnapshot)
}
