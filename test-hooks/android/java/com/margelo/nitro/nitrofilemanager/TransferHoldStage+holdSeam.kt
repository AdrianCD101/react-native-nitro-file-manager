package com.margelo.nitro.nitrofilemanager

internal val TransferHoldStage.holdSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.transferChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.transferSettle
  }
