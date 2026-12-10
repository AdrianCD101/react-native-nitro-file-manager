package com.margelo.nitro.nitrofilemanager

import android.content.ContentResolver
import android.content.res.AssetFileDescriptor
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.RemoteException
import android.provider.DocumentsContract
import java.io.FileNotFoundException

/**
 * `ContentResolver` reads lose [signal] in `DocumentsProvider`, so a cloud download cannot stop.
 * A document URI opens through the client's `openAssetFile`, which passes it to `openDocument`.
 */
internal object PickerSourceOpen {
  fun open(uri: Uri, resolver: ContentResolver, signal: CancellationSignal?): AssetFileDescriptor? {
    if (uri.scheme != ContentResolver.SCHEME_CONTENT || !DocumentsContract.isDocumentUri(ApplicationContext.application(), uri)) {
      return resolver.openAssetFileDescriptor(uri, "r", signal)
    }
    signal?.throwIfCanceled()
    val client = resolver.acquireUnstableContentProviderClient(uri)
      ?: throw FileNotFoundException("No provider for $uri")
    try {
      return client.openAssetFile(uri, "r", signal)
    } catch (error: RemoteException) {
      throw FileSystemException(FileSystemErrorCode.IO_ERROR, "The provider stopped while opening the source", error)
    } finally {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        client.close()
      } else {
        @Suppress("DEPRECATION")
        client.release()
      }
    }
  }
}
