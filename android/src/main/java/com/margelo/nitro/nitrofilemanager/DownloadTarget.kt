package com.margelo.nitro.nitrofilemanager

import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFile

/** Where a download's bytes go, as far as it is known before the reply. */
internal sealed interface DownloadTarget {
  class ExactFile(val file: UnifiedFile) : DownloadTarget

  /** The reply names the file. */
  class NamedInFolder(val folder: UnifiedFile) : DownloadTarget

  /** What the first reply settled: folder, destination name and partial file. */
  class Resumed(val data: DownloadResumeData, val folder: UnifiedFile) : DownloadTarget
}
