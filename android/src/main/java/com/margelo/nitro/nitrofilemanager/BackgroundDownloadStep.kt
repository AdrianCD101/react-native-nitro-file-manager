package com.margelo.nitro.nitrofilemanager

/** What follows one attempt of a background download. */
internal enum class BackgroundDownloadStep {
  /** The attempt received new bytes before its connection failed: another follows from the partial file. */
  AGAIN,
  /** The device has no usable network. Not an attempt: the job ends and asks to run again. */
  WAIT,
  /** The download has its outcome. */
  ENDED,
  /** The system stopped the job. The record stays active. */
  STOPPED,
}
