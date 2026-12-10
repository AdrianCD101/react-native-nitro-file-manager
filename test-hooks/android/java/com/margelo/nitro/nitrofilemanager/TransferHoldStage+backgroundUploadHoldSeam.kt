package com.margelo.nitro.nitrofilemanager

internal val TransferHoldStage.backgroundUploadHoldSeam: FirstStepHoldSeam
  get() = when (this) {
    TransferHoldStage.AFTER_FIRST_CHUNK -> FirstStepHoldSeam.backgroundUploadChunk
    TransferHoldStage.BEFORE_SETTLE -> FirstStepHoldSeam.backgroundUploadSettle
  }
