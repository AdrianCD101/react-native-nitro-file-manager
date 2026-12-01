package com.margelo.nitro.nitrofilemanager

import android.net.Uri
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise

/** Test-only root: read back and remove MediaStore rows that `Gallery.save` created. */
@Keep
@DoNotStrip
class HybridGalleryTestHooks : HybridGalleryTestHooksSpec() {
  /** Rows this app inserted are readable and deletable without a media-read grant on API 29+. */
  override val readAuthorization: GalleryReadAuthorization get() = GalleryReadAuthorization.AUTHORIZED

  override fun inspectAsset(identifier: String): Promise<GalleryAssetInspection> =
    FileSystemDispatcher.async { MediaStoreInspector.inspect(Uri.parse(identifier)) }

  override fun deleteAssets(identifiers: Array<String>): Promise<Double> =
    FileSystemDispatcher.async { MediaStoreInspector.delete(identifiers.map(Uri::parse)).toDouble() }
}
