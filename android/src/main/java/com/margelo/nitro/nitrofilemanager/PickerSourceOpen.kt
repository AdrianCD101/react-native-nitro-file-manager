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
 * Opens a picked source for reading so that [signal] reaches the provider.
 *
 * `ContentResolver.openInputStream`, `openFileDescriptor(uri, "r", signal)` and
 * `openAssetFileDescriptor(uri, "r", signal)` all route a read through
 * `openTypedAssetFileDescriptor` with the wildcard MIME type, and `DocumentsProvider` answers that typed
 * call with an untyped open that drops the signal: `openDocument` sees `null`, so a cloud
 * provider downloading a file cannot be stopped. A document URI is therefore opened through
 * the provider client's `openAssetFile(uri, "r", signal)`, which `DocumentsProvider` passes
 * straight to `openDocument(id, "r", signal)`. That is the same untyped read the typed route
 * ends in, so pipes, unknown lengths and every provider's MIME handling are unchanged.
 * Every other URI keeps the resolver's own read path, which still forwards the signal to a
 * provider that implements `openTypedAssetFile`.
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
