package com.margelo.nitro.nitrofilemanager

/** Test seam: the registry's committed generation, read from disk without the registry's serial
 * owner, so it answers while a grant release is parked under that owner. The store replaces its
 * file only by an atomic rename, so a read sees one whole generation. Nothing is written. */
internal object PickerRegistryInspector {
  fun committed(): PickerCommittedRegistry {
    val state = PickerRegistrationStore(ApplicationContext.application()).state
    val referenced = state.entries.values.mapNotNull { it.grant }.toSet()
    return PickerCommittedRegistry(
      registrations = state.entries.keys.map(PickerToken::encode).sorted().toTypedArray(),
      pendingGrantReleases = state.grants.keys.filter { it !in referenced }.sorted().toTypedArray(),
    )
  }
}
