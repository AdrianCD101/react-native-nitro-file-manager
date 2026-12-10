package com.margelo.nitro.nitrofilemanager

internal enum class BackgroundDownloadStep {
  /** New bytes arrived before the connection failed: another attempt follows. */
  AGAIN,
  /** No usable network: not an attempt; the job ends and asks to run again. */
  WAIT,
  ENDED,
  /** The record stays active. */
  STOPPED,
}
