package com.margelo.nitro.nitrofilemanager

/** What follows one step of a background upload's job. */
internal enum class BackgroundUploadStep {
  /** The attempt sent more bytes than every attempt before it before its connection failed: the snapshot is sent again. */
  AGAIN,
  /** The device has no usable network. Not an attempt: the job ends and asks to run again. */
  WAIT,
  /** The upload has its outcome. */
  ENDED,
  /** The system stopped the job. The record stays active. */
  STOPPED,
}
