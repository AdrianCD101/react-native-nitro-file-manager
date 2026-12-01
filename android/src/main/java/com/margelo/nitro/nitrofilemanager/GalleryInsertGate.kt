package com.margelo.nitro.nitrofilemanager

internal object GalleryInsertGate : MediaStoreInsertGate {
  override fun afterChunk() = Unit

  override fun commit(reveal: () -> Unit) {
    if (PickerTestSeams.consumeGalleryRevealFailure()) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "MediaStore reveal failed (test seam)")
    }
    reveal()
  }
}
