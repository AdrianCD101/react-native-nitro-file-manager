// Android: the connection dies with the process, so the rerun job's second request finishes.
import { awaitBodyServed } from './network-fixture-lib.mjs'

await awaitBodyServed('android', 2)
