package com.margelo.nitro.nitrofilemanager

/**
 * The `memorySize` every `HybridFile` and `HybridDirectory` reports, in bytes.
 *
 * The real cost of an entry is not heap: Nitro holds each one through 3 JNI global references
 * (one per C++ class in the HybridObject, FileSystemEntry and File/Directory chain), and ART
 * aborts the process past 51,200 of them, about 17,000 entries. A dropped entry keeps its
 * references until Hermes collects its JS object, and with no reported size Hermes counts it
 * as a few dozen bytes, so a loop could build up that many before a collection ran.
 * Reporting this much per entry makes Hermes collect dropped entries well before the table fills.
 */
internal const val ENTRY_MEMORY_SIZE: Long = 4L * 1024
