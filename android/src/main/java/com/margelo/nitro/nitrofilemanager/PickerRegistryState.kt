package com.margelo.nitro.nitrofilemanager

internal data class PickerRegistryState(
  val entries: Map<String, PersistedEntry> = emptyMap(),
  val grants: Map<String, PickerGrantRecord> = emptyMap(),
)
