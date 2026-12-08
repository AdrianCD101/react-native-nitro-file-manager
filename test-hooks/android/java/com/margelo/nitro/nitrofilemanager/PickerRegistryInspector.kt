package com.margelo.nitro.nitrofilemanager

/** Test seam: the registry's committed generation, read from disk without the registry's serial
 * owner, so it answers while a grant release is parked under that owner. The store replaces its
 * file only by an atomic rename, so each read sees one whole generation. Nothing is written. */
internal object PickerRegistryInspector {
  /** Tokens of the committed registrations, sorted. */
  fun registrations(): Array<String> =
    committed().entries.keys.map(PickerToken::encode).sorted().toTypedArray()

  /** Grant records that no committed registration references, sorted. */
  fun pendingGrantReleases(): Array<String> {
    val state = committed()
    val referenced = state.entries.values.mapNotNull { it.grant }.toSet()
    return state.grants.keys.filter { it !in referenced }.sorted().toTypedArray()
  }

  private fun committed() = PickerRegistrationStore(ApplicationContext.application()).state
}
