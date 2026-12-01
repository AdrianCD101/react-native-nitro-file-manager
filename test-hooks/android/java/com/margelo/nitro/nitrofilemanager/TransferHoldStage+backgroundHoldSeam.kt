package com.margelo.nitro.nitrofilemanager

/** The one-shot hold armed for this stage of the next background download. */
internal val TransferHoldStage.backgroundHoldSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.backgroundChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.backgroundSettle
  }
