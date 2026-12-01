package com.margelo.nitro.nitrofilemanager

/** Lifecycle of one request barrier, shared by its worker and test waiter. */
internal enum class FirstStepHoldState { ARMED, CLAIMED, HELD, RELEASED, TIMED_OUT }
