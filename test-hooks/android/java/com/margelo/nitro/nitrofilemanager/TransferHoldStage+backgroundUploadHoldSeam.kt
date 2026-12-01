package com.margelo.nitro.nitrofilemanager

/** The one-shot hold armed for this stage of the next background upload attempt. */
internal val TransferHoldStage.backgroundUploadHoldSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.backgroundUploadChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.backgroundUploadSettle
  }
