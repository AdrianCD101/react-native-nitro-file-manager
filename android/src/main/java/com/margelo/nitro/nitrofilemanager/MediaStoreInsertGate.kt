package com.margelo.nitro.nitrofilemanager

/** Caller-owned cancellation checks and the final transition before a row becomes visible. */
internal interface MediaStoreInsertGate {
  /** May block the copy worker on a caller-owned hold. */
  fun afterChunk()
  fun commit(reveal: () -> Unit)
}
