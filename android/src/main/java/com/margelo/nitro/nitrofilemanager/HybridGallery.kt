package com.margelo.nitro.nitrofilemanager

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

@Keep
@DoNotStrip
class HybridGallery : HybridGallerySpec() {
  override val supportsSave: Boolean get() = GalleryMediaStore.isSupported

  override fun save(file: EntryReference, options: GallerySaveRequest?): Promise<String> {
    val native = file.resolveFile() as? HybridFile
      ?: return Promise.rejected(FileSystemException(FileSystemErrorCode.INVALID_ARGUMENT, "Expected a file created by this library"))
    val source = native.backend
    val album = options?.androidAlbum
    return FileSystemDispatcher.async { GalleryMediaStore.save(source, album) }
  }
}
