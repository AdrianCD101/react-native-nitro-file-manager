package com.margelo.nitro.nitrofilemanager

/**
 * Bypasses the registry's serial owner, so it answers while a grant release is parked there.
 * The store replaces its file by atomic rename, so each read sees one whole generation.
 */
internal object PickerRegistryInspector {
  fun registrations(): Array<String> =
    committed().entries.keys.map(PickerToken::encode).sorted().toTypedArray()

  fun pendingGrantReleases(): Array<String> {
    val state = committed()
    val referenced = state.entries.values.mapNotNull { it.grant }.toSet()
    return state.grants.keys.filter { it !in referenced }.sorted().toTypedArray()
  }

  private fun committed() = PickerRegistrationStore(ApplicationContext.application()).state
}
