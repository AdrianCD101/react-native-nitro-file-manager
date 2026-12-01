package com.margelo.nitro.nitrofilemanager

import android.os.Process
import java.util.UUID

/** Test seam: this native process's identity. It is fixed for the process lifetime, so a React
 * runtime reload keeps it, and a replacement process gets a new one. The id is random, so a
 * reused PID is never mistaken for the same process. */
internal object NativeProcessWitness {
  val identity = NativeProcessIdentity(id = UUID.randomUUID().toString(), pid = Process.myPid().toDouble())
}
