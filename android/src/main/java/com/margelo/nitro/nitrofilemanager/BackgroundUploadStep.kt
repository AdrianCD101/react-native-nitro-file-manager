package com.margelo.nitro.nitrofilemanager

internal enum class BackgroundUploadStep {
  /** The attempt sent more than every earlier one before its connection failed: send again. */
  AGAIN,
  /** No usable network: not an attempt; the job ends and asks to run again. */
  WAIT,
  ENDED,
  /** The record stays active. */
  STOPPED,
}
