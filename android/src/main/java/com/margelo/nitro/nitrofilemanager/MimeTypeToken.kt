package com.margelo.nitro.nitrofilemanager

/** Shared ASCII MIME token validation for picker filters and provider metadata. */
internal object MimeTypeToken {
  private val token = Regex("[A-Za-z0-9!#$&^_.+-]+")

  fun matches(value: String): Boolean = token.matches(value)

  fun isMimeType(value: String, allowWildcardSubtype: Boolean = false): Boolean {
    val slash = value.indexOf('/')
    if (slash <= 0 || slash != value.lastIndexOf('/')) return false
    val subtype = value.substring(slash + 1)
    return matches(value.substring(0, slash)) &&
      (allowWildcardSubtype && subtype == "*" || matches(subtype))
  }
}
