package com.margelo.nitro.nitrofilemanager

import java.nio.ByteBuffer

/** Snapshot this buffer into direct chunks without changing its position or limit. */
internal fun ByteBuffer.directChunks(): List<ByteBuffer> {
  val view = duplicate()
  val chunkCount = ((view.remaining().toLong() + DIRECT_CHUNK_SIZE - 1) / DIRECT_CHUNK_SIZE).toInt()
  val chunks = ArrayList<ByteBuffer>(chunkCount)
  while (view.hasRemaining()) {
    val length = minOf(view.remaining(), DIRECT_CHUNK_SIZE)
    val chunk = ByteBuffer.allocateDirect(length)
    val piece = view.slice()
    piece.limit(length)
    chunk.put(piece).flip()
    view.position(view.position() + length)
    chunks.add(chunk)
  }
  return chunks
}

/** 8 MiB keeps the chunk count small while keeping each direct allocation reliable. */
private const val DIRECT_CHUNK_SIZE = 8 * 1024 * 1024
