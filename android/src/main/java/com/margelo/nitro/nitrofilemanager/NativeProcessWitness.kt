package com.margelo.nitro.nitrofilemanager

import android.os.Process
import java.util.UUID

/** Test seam: fixed per process; a random id, so a reused PID is never the same process. */
internal object NativeProcessWitness {
  val identity = NativeProcessIdentity(id = UUID.randomUUID().toString(), pid = Process.myPid().toDouble())
}
