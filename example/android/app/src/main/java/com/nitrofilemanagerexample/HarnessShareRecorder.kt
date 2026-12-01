package com.nitrofilemanagerexample

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/**
 * Records what a share intent delivered, as JSON at `cache/harness-received/result.json`, and
 * copies every stream to `cache/harness-received/received/<n>/<name>` in `EXTRA_STREAM` order.
 *
 * Behaviour is set by `cache/harness-received/control.json`, written by the test before the
 * share (all keys optional): `readDelayMs` waits before the first read, `rereadAfterMs` reads
 * every stream a second time after that wait, `holdMs` keeps a read descriptor per stream open
 * after the Activity finishes (until `release: true` appears in the control file, or holdMs
 * passes). `result.json` is written atomically: phase `arrived` with URIs and MIME types,
 * then phase `done`. The receiver shares the app's uid, so it proves the provider and staged
 * bytes, not a foreign URI grant.
 */
internal object HarnessShareRecorder {
  fun handle(context: Context, intent: Intent, finishActivity: () -> Unit) {
    val directory = File(context.cacheDir, "harness-received").apply { mkdirs() }
    val control = readControl(directory)
    val resolver = context.contentResolver
    val uris = streams(intent)
    val result = JSONObject()
      .put("action", intent.action)
      .put("type", intent.type)
      .put("clipItems", intent.clipData?.itemCount ?: 0)
      .put("text", intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: JSONObject.NULL)
      .put("subject", intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: JSONObject.NULL)
    val entries = JSONArray()
    val held = mutableListOf<ParcelFileDescriptor>()
    try {
      uris.forEachIndexed { index, uri ->
        entries.put(JSONObject().put("uri", uri.toString()).put("mime", mime(resolver, uri)).put("name", name(resolver, uri)))
      }
      write(directory, result.put("phase", "arrived").put("streams", entries))
      if (control.optLong("readDelayMs") > 0) Thread.sleep(control.optLong("readDelayMs"))
      uris.forEachIndexed { index, uri ->
        val entry = entries.getJSONObject(index)
        try {
          val copy = File(File(File(directory, "received"), index.toString()), entry.optString("name", "stream").ifEmpty { "stream" })
          copy.parentFile?.mkdirs()
          val read = copyAndHash(resolver, uri, copy)
          entry.put("size", read.first).put("sha256", read.second).put("savedPath", "received/$index/${copy.name}")
          if (control.optLong("holdMs") > 0) resolver.openFileDescriptor(uri, "r")?.let { held.add(it) }
        } catch (error: Throwable) {
          entry.put("error", error.toString())
        }
      }
      if (control.optLong("rereadAfterMs") > 0) {
        Thread.sleep(control.optLong("rereadAfterMs"))
        uris.forEachIndexed { index, uri ->
          val reread = JSONObject()
          try { reread.put("sha256", hash(resolver, uri)) } catch (error: Throwable) { reread.put("error", error.toString()) }
          entries.getJSONObject(index).put("reread", reread)
        }
      }
      result.put("holding", held.isNotEmpty())
    } catch (error: Throwable) {
      result.put("error", error.toString())
    }
    write(directory, result.put("phase", "done").put("streams", entries))
    finishActivity()
    hold(directory, held, control.optLong("holdMs"))
  }

  /** Holds the descriptors after the Activity is gone, so only the provider's pin protects the batch. */
  private fun hold(directory: File, held: List<ParcelFileDescriptor>, holdMs: Long) {
    if (held.isEmpty()) return
    val deadline = System.currentTimeMillis() + holdMs
    try {
      while (System.currentTimeMillis() < deadline && !readControl(directory).optBoolean("release")) Thread.sleep(100)
    } finally {
      held.forEach { try { it.close() } catch (_: Throwable) {} }
    }
  }

  private fun readControl(directory: File): JSONObject =
    try { JSONObject(File(directory, "control.json").readText()) } catch (_: Throwable) { JSONObject() }

  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri> =
    if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
      (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
      else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)) ?: emptyList()
    } else {
      listOfNotNull(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
      else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
    }

  private fun mime(resolver: ContentResolver, uri: Uri): String? = try { resolver.getType(uri) } catch (_: Throwable) { null }

  private fun name(resolver: ContentResolver, uri: Uri): String =
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    } catch (_: Throwable) { null } ?: (uri.lastPathSegment ?: "stream")

  private fun copyAndHash(resolver: ContentResolver, uri: Uri, destination: File): Pair<Long, String> {
    val digest = MessageDigest.getInstance("SHA-256")
    var size = 0L
    val input = resolver.openInputStream(uri) ?: throw java.io.FileNotFoundException(uri.toString())
    input.use { source ->
      destination.outputStream().use { sink ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val count = source.read(buffer)
          if (count < 0) break
          digest.update(buffer, 0, count)
          sink.write(buffer, 0, count)
          size += count
        }
      }
    }
    return size to hex(digest.digest())
  }

  private fun hash(resolver: ContentResolver, uri: Uri): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val input = resolver.openInputStream(uri) ?: throw java.io.FileNotFoundException(uri.toString())
    input.use { source ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val count = source.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
      }
    }
    return hex(digest.digest())
  }

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }

  private fun write(directory: File, json: JSONObject) {
    val temporary = File(directory, "result.json.tmp")
    temporary.writeText(json.toString())
    if (!temporary.renameTo(File(directory, "result.json"))) throw java.io.IOException("Could not publish result.json")
  }
}
