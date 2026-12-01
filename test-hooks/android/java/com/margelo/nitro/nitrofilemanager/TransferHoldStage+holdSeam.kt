package com.margelo.nitro.nitrofilemanager

/** The one-shot hold armed for this stage of the next transfer. */
internal val TransferHoldStage.holdSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.transferChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.transferSettle
  }
