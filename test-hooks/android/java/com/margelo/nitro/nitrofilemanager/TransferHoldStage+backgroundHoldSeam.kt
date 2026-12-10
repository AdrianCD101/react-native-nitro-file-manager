package com.margelo.nitro.nitrofilemanager

internal val TransferHoldStage.backgroundHoldSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.backgroundChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.backgroundSettle
  }
