// Wait until the AN-1 body was served to its end. On iOS the transfer stays in the system's
// hands across the kill, so the one request the app started is the one that finishes.
import { awaitBodyServed } from './network-fixture-lib.mjs'

await awaitBodyServed('ios', 1)
