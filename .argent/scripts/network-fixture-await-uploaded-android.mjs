// Wait until the AN-2 body was received to its end. On Android the connection dies with the
// process, so the system's job scheduler runs the job again and a second request, with the
// snapshot from its first byte, is the one that finishes.
import { awaitUploadReceived } from './network-fixture-lib.mjs'

await awaitUploadReceived('android', 2)
