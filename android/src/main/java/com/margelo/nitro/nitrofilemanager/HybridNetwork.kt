package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import com.margelo.nitro.nitrofilemanager.unifiedfile.UnifiedFileResolver

/**
 * Creating it loads nothing: OkHttp starts with the first transfer. It touches no API 34 symbol
 * itself, so it loads on every device the library supports.
 */
@Keep
@DoNotStrip
class HybridNetwork : HybridNetworkSpec() {
  init {
    // Creating the root is the app using Network: active records that lost their job get one again.
    BackgroundDownloads.wake()
    BackgroundUploads.wake()
  }

  override fun createOperation(): HybridTransferOperationSpec = HybridTransferOperation()

  override fun download(
    operation: HybridTransferOperationSpec,
    url: String,
    destination: EntryReference,
    request: DownloadRequest,
    onProgress: ((progress: ByteProgress) -> Unit)?,
    onResumeData: ((resumeData: String) -> Unit)?,
  ): Promise<HybridFileSpec> = starting {
    val transfer = transferOf(operation)
    val target = FileSystemRelocation.target(destination.resolve())
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Destination must be a File or Directory from this library")
    val plan = DownloadPlan(
      url = TransferRequests.url(url),
      headers = request.headers.orEmpty(),
      overwrite = request.overwrite ?: false,
      resumable = request.resumable ?: false,
      target = if (target.isDirectory) DownloadTarget.NamedInFolder(target.file) else DownloadTarget.ExactFile(target.file),
    )
    NetworkTransfers.run(transfer, target.file) { holds ->
      val claim = PartialFileClaim(transfer)
      val given = { data: DownloadResumeData ->
        claim.take(data.partialName)
        onResumeData?.invoke(data.encoded())
        Unit
      }
      try {
        DownloadTransfer(transfer, plan, holds, onProgress?.let(::TransferProgressReporter), given).run()
      } finally {
        claim.release()
      }
    }
  }

  override fun resumeDownload(
    operation: HybridTransferOperationSpec,
    resumeData: String,
    request: ResumeDownloadRequest,
    onProgress: ((progress: ByteProgress) -> Unit)?,
    onResumeData: ((resumeData: String) -> Unit)?,
  ): Promise<HybridFileSpec> = starting {
    val transfer = transferOf(operation)
    val data = DownloadResumeData.decode(resumeData)
    val folder = UnifiedFileResolver.resolve(data.folderUri, isDirectory = true)
    val plan = DownloadPlan(
      url = TransferRequests.url(request.url ?: data.url),
      headers = request.headers ?: data.headers,
      overwrite = data.overwrite,
      resumable = true,
      target = DownloadTarget.Resumed(data, folder),
    )
    NetworkTransfers.run(transfer, folder) { holds ->
      val claim = PartialFileClaim(transfer)
      val given = onResumeData?.let { notify -> { data: DownloadResumeData -> notify(data.encoded()) } }
      try {
        claim.take(data.partialName)
        DownloadTransfer(transfer, plan, holds, onProgress?.let(::TransferProgressReporter), given).run()
      } finally {
        claim.release()
      }
    }
  }

  override fun discardResumeData(resumeData: String): Promise<Unit> = FileSystemDispatcher.async {
    val data = DownloadResumeData.decode(resumeData)
    UnifiedFileResolver.resolve(data.folderUri, isDirectory = true)
      .child(data.partialName, isDirectory = false)
      .removeFile(idempotent = true)
  }

  override fun upload(
    operation: HybridTransferOperationSpec,
    source: EntryReference,
    url: String,
    request: UploadRequest,
    onProgress: ((progress: ByteProgress) -> Unit)?,
  ): Promise<UploadResult> = starting {
    val transfer = transferOf(operation)
    val target = FileSystemRelocation.target(source.resolve())
    if (target == null || target.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a File created by this library")
    }
    val httpUrl = TransferRequests.url(url)
    NetworkTransfers.run(transfer, target.file) { holds ->
      UploadTransfer(transfer, target.file, httpUrl, request, holds, onProgress?.let(::TransferProgressReporter)).run()
    }
  }

  override val supportsBackgroundDownloads: Boolean get() = BackgroundDownloadSupport.isSupported

  override fun backgroundDownload(
    operation: HybridTransferOperationSpec,
    url: String,
    destination: EntryReference,
    request: BackgroundDownloadRequest,
    onProgress: ((progress: ByteProgress) -> Unit)?,
  ): Promise<HybridFileSpec> = starting {
    BackgroundDownloadSupport.require()
    val transfer = transferOf(operation)
    val draft = StoredBackgroundDownload.draft(url, destination, request)
    AppForeground.require()
    BackgroundDownloads.start(draft, transfer, onProgress)
  }

  override fun pendingBackgroundDownloads(): Promise<Array<BackgroundDownloadRecord>> = BackgroundDownloads.pending()

  override fun attachBackgroundDownload(
    operation: HybridTransferOperationSpec,
    id: String,
    onProgress: ((progress: ByteProgress) -> Unit)?,
  ): Promise<HybridFileSpec> = starting { BackgroundDownloads.attach(id, transferOf(operation), onProgress) }

  override val supportsBackgroundUploads: Boolean get() = BackgroundUploadSupport.isSupported

  override fun backgroundUpload(
    operation: HybridTransferOperationSpec,
    source: EntryReference,
    url: String,
    request: BackgroundUploadRequest,
    onProgress: ((progress: ByteProgress) -> Unit)?,
  ): Promise<BackgroundUploadResult> = starting {
    BackgroundUploadSupport.require()
    val transfer = transferOf(operation)
    val target = FileSystemRelocation.target(source.resolve())
    if (target == null || target.isDirectory) {
      throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a File created by this library")
    }
    val draft = StoredBackgroundUpload.draft(target.file.uri, url, request)
    AppForeground.require()
    BackgroundUploads.start(draft, target.file, transfer, onProgress)
  }

  override fun pendingBackgroundUploads(): Promise<Array<BackgroundUploadRecord>> = BackgroundUploads.pending()

  override fun attachBackgroundUpload(
    operation: HybridTransferOperationSpec,
    id: String,
    onProgress: ((progress: ByteProgress) -> Unit)?,
  ): Promise<BackgroundUploadResult> = starting { BackgroundUploads.attach(id, transferOf(operation), onProgress) }

  /** A request whose inputs fail validation on the JS thread rejects rather than throws. */
  private inline fun <T> starting(start: () -> Promise<T>): Promise<T> {
    try {
      return start()
    } catch (error: Throwable) {
      return Promise.rejected(FileSystemException.convert(error))
    }
  }

  private fun transferOf(operation: HybridTransferOperationSpec): HybridTransferOperation =
    operation as? HybridTransferOperation
      ?: throw FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Invalid transfer operation")
}
