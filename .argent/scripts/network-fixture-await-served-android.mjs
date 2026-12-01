// Wait until the AN-1 body was served to its end. On Android the connection dies with the
// process, so the system's job scheduler runs the job again and a second request, for the
// rest of the file, is the one that finishes.
import { awaitBodyServed } from './network-fixture-lib.mjs'

await awaitBodyServed('android', 2)
