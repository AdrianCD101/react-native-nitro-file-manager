package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Where a download's bytes go, as far as it is known before the reply. */
internal sealed interface DownloadTarget {
  /** A File destination: the exact target. */
  class ExactFile(val file: UnifiedFile) : DownloadTarget

  /** A Directory destination: the reply names the file. */
  class NamedInFolder(val folder: UnifiedFile) : DownloadTarget

  /** A resumed download: the folder, destination name and partial file the first reply settled. */
  class Resumed(val data: DownloadResumeData, val folder: UnifiedFile) : DownloadTarget
}
