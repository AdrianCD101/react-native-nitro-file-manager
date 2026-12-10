// iOS keeps the transfer across the kill, so the one request the app started finishes.
import { awaitBodyServed } from './network-fixture-lib.mjs'

await awaitBodyServed('ios', 1)
